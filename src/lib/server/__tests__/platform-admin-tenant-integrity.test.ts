import crypto from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Platform-admin money integrity against a stateful in-memory fake of
 * the Prisma surface the SaaS mutations use. The fake's $transaction
 * runs the callback against one mutable state object (modelling a
 * single transaction's snapshot), so replay, conflict, and
 * reactivation-with-payment behavior are genuinely exercised rather
 * than asserted from call shapes alone.
 *
 * Tenant boundaries pinned here:
 * - A standalone SaaS payment replayed under the same idempotency key
 *   with DIFFERENT details is rejected, never silently answered with
 *   the original payment (a token copied into a second payment form
 *   must not report the new payment as recorded).
 * - A reactivation that carries a payment records that payment even
 *   when a live trial remains underneath the suspension: the form
 *   offers "Grant a new paid period" on every reactivation, and a
 *   filled-in payment must never be dropped.
 * - Offer decisions are conditional on the row still awaiting a
 *   decision, and the audit is scoped to the offer's own gym.
 */
const { fakeDb, state, resetFake } = vi.hoisted(() => {
  interface Row {
    [key: string]: unknown;
  }
  interface State {
    subscription: Row | null;
    payments: Row[];
    offers: Row[];
    audits: Row[];
  }
  const state: State = {
    subscription: null,
    payments: [],
    offers: [],
    audits: [],
  };
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const subscriptionApi = {
    findUnique: async (args: { where: { organizationId: string } }) =>
      state.subscription?.organizationId === args.where.organizationId
        ? state.subscription
        : null,
    create: async (args: { data: Row }) => {
      const row: Row = {
        id: nextId("sub"),
        suspendedAt: null,
        suspendedByClerkUserId: null,
        suspensionReason: null,
        paidThroughAt: null,
        paidPeriodStartAt: null,
        paidPeriodEndAt: null,
        trialEndsAt: null,
        trialStartedAt: null,
        offerPromptDismissedAt: null,
        ...args.data,
      };
      state.subscription = row;
      return row;
    },
    update: async (args: { where: { id: string }; data: Row }) => {
      if (!state.subscription || state.subscription.id !== args.where.id) {
        throw new Error("subscription row not found");
      }
      Object.assign(state.subscription, args.data);
      return state.subscription;
    },
  };

  const paymentApi = {
    findUnique: async (args: {
      where: {
        organizationId_idempotencyKey: {
          organizationId: string;
          idempotencyKey: string;
        };
      };
    }) =>
      state.payments.find(
        (p) =>
          p.organizationId ===
            args.where.organizationId_idempotencyKey.organizationId &&
          p.idempotencyKey ===
            args.where.organizationId_idempotencyKey.idempotencyKey,
      ) ?? null,
    findFirst: async (args: { where: { idempotencyKey: string } }) =>
      state.payments.find(
        (p) => p.idempotencyKey === args.where.idempotencyKey,
      ) ?? null,
    create: async (args: { data: Row }) => {
      const row: Row = { id: nextId("pay"), ...args.data };
      state.payments.push(row);
      return row;
    },
  };

  const offerApi = {
    updateMany: async (args: {
      where: { id: string; status: string };
      data: Row;
    }) => {
      const offer = state.offers.find(
        (o) => o.id === args.where.id && o.status === args.where.status,
      );
      if (!offer) return { count: 0 };
      Object.assign(offer, args.data);
      return { count: 1 };
    },
    findUniqueOrThrow: async (args: { where: { id: string } }) => {
      const offer = state.offers.find((o) => o.id === args.where.id);
      if (!offer) throw new Error("offer not found");
      return offer;
    },
  };

  const tx = {
    organizationSubscription: subscriptionApi,
    saasSubscriptionPayment: paymentApi,
    saasOfferRequest: offerApi,
    auditLog: {
      create: async (args: { data: Row }) => {
        const row: Row = { id: nextId("audit"), ...args.data };
        state.audits.push(row);
        return row;
      },
    },
    $executeRaw: async () => 0,
  };

  type FakeTx = typeof tx;

  const fakeDb = {
    $transaction: async (fn: (tx: FakeTx) => Promise<unknown>) => fn(tx),
    saasSubscriptionPayment: paymentApi,
    organizationSubscription: subscriptionApi,
  };

  function resetFake() {
    state.subscription = null;
    state.payments = [];
    state.offers = [];
    state.audits = [];
    seq = 0;
  }

  return { fakeDb, state, resetFake };
});

vi.mock("@/lib/server/db", () => ({ db: fakeDb }));

import {
  reactivateOrganization,
  recordSaasPaymentAndActivate,
  reviewOffer,
  type PlatformAdminContext,
} from "../platform-admin";

const admin: PlatformAdminContext = {
  clerkUserId: "user_admin",
  userId: "admin-user-id",
};

const DAY_MS = 24 * 60 * 60_000;

function dayString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** A 30-day paid period starting today, as the admin forms submit it. */
function paidPeriod() {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  return {
    receivedAt: dayString(start),
    periodStartAt: dayString(start),
    periodEndAt: dayString(new Date(start.getTime() + 30 * DAY_MS)),
  };
}

function seedSubscription(overrides: Record<string, unknown> = {}) {
  state.subscription = {
    id: "sub-1",
    organizationId: "org-1",
    suspendedAt: null,
    suspendedByClerkUserId: null,
    suspensionReason: null,
    paidThroughAt: null,
    paidPeriodStartAt: null,
    paidPeriodEndAt: null,
    trialEndsAt: null,
    trialStartedAt: null,
    offerPromptDismissedAt: null,
    ...overrides,
  };
}

describe("recordSaasPaymentAndActivate idempotency conflicts", () => {
  beforeEach(() => {
    resetFake();
    seedSubscription();
  });

  function paymentInput(idempotencyKey: string, amount = "4999.50") {
    return {
      organizationId: "org-1",
      amount,
      ...paidPeriod(),
      reference: "UTR-TEST-1",
      notes: "test payment",
      idempotencyKey,
    };
  }

  it("replays the same key with the same payment without a second row or audit", async () => {
    const key = crypto.randomUUID();
    const first = await recordSaasPaymentAndActivate(admin, paymentInput(key));
    expect(first.state).toBe("ACTIVE");
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
    const second = await recordSaasPaymentAndActivate(
      admin,
      paymentInput(key),
    );
    expect(second.payment.id).toBe(first.payment.id);
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
  });

  it("rejects the same key with a different amount and records nothing new", async () => {
    const key = crypto.randomUUID();
    await recordSaasPaymentAndActivate(admin, paymentInput(key));
    await expect(
      recordSaasPaymentAndActivate(admin, paymentInput(key, "100.00")),
    ).rejects.toThrow("different payment");
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
  });

  it("rejects the same key with a different covered period", async () => {
    const key = crypto.randomUUID();
    await recordSaasPaymentAndActivate(admin, paymentInput(key));
    const later = paidPeriod();
    later.periodEndAt = dayString(
      new Date(new Date(`${later.periodEndAt}T00:00:00.000Z`).getTime() + 30 * DAY_MS),
    );
    await expect(
      recordSaasPaymentAndActivate(admin, {
        organizationId: "org-1",
        amount: "4999.50",
        ...later,
        reference: "UTR-TEST-1",
        notes: "test payment",
        idempotencyKey: key,
      }),
    ).rejects.toThrow("different payment");
    expect(state.payments).toHaveLength(1);
  });
});

describe("reactivateOrganization records a supplied payment", () => {
  beforeEach(() => {
    resetFake();
  });

  it("records the payment when a live trial remains under the suspension", async () => {
    const now = new Date();
    seedSubscription({
      trialEndsAt: new Date(now.getTime() + 3 * DAY_MS),
      suspendedAt: new Date(now.getTime() - 60_000),
      suspensionReason: "test suspension",
    });
    const result = await reactivateOrganization(admin, {
      organizationId: "org-1",
      reason: "reactivate with payment",
      payment: {
        organizationId: "org-1",
        amount: "3000",
        ...paidPeriod(),
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect(result).toBe("ACTIVE");
    expect(state.payments).toHaveLength(1);
    expect(state.subscription?.suspendedAt).toBeNull();
    expect(
      state.audits.filter((a) => a.event === "SAAS_PAYMENT_RECORDED"),
    ).toHaveLength(1);
    expect(
      state.audits.filter(
        (a) => a.event === "SAAS_SUBSCRIPTION_REACTIVATED",
      ),
    ).toHaveLength(1);
  });

  it("reactivates on the live trial alone without recording a payment", async () => {
    const now = new Date();
    seedSubscription({
      trialEndsAt: new Date(now.getTime() + 3 * DAY_MS),
      suspendedAt: new Date(now.getTime() - 60_000),
      suspensionReason: "test suspension",
    });
    const result = await reactivateOrganization(admin, {
      organizationId: "org-1",
      reason: "reactivate on trial",
    });
    expect(result).toBe("TRIAL_ACTIVE");
    expect(state.payments).toHaveLength(0);
    expect(state.subscription?.suspendedAt).toBeNull();
  });

  it("still refuses reactivation with no entitlement and no payment", async () => {
    seedSubscription({
      trialEndsAt: new Date(Date.now() - DAY_MS),
      suspendedAt: new Date(),
      suspensionReason: "test suspension",
    });
    await expect(
      reactivateOrganization(admin, {
        organizationId: "org-1",
        reason: "no entitlement",
      }),
    ).rejects.toThrow("No valid trial or paid period remains");
    expect(state.subscription?.suspendedAt).not.toBeNull();
  });
});

describe("reviewOffer scoping", () => {
  beforeEach(() => {
    resetFake();
    state.offers.push(
      {
        id: "offer-a",
        organizationId: "org-1",
        status: "REQUESTED",
        discountPercent: null,
      },
      {
        id: "offer-b",
        organizationId: "org-2",
        status: "REQUESTED",
        discountPercent: null,
      },
    );
  });

  it("decides only the named offer, audits its own gym, and rejects a second decision", async () => {
    const decided = await reviewOffer(admin, {
      offerId: "offer-a",
      decision: "APPROVED",
      discountPercent: "10",
    });
    expect(decided.status).toBe("APPROVED");
    expect(decided.discountPercent).toBe(10);
    const other = state.offers.find((o) => o.id === "offer-b");
    expect(other?.status).toBe("REQUESTED");
    const audit = state.audits.find(
      (a) => a.event === "SAAS_OFFER_APPROVED",
    );
    expect(audit?.organizationId).toBe("org-1");
    await expect(
      reviewOffer(admin, {
        offerId: "offer-a",
        decision: "DECLINED",
      }),
    ).rejects.toThrow("no longer awaiting a decision");
    expect(state.audits).toHaveLength(1);
  });
});
