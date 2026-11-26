import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  mockOrgMembershipFindFirst,
  mockMemberFindMany,
  mockPaymentGroupBy,
  mockPaymentReversalGroupBy,
} = vi.hoisted(() => ({
  mockOrgMembershipFindFirst: vi.fn(),
  mockMemberFindMany: vi.fn(),
  mockPaymentGroupBy: vi.fn(),
  mockPaymentReversalGroupBy: vi.fn(),
}));

vi.mock("@/lib/server/db", () => ({
  db: {
    organizationSubscription: { findUnique: vi.fn(async () => ({ suspendedAt: null, paidThroughAt: null, trialEndsAt: new Date(Date.now() + 7 * 24 * 60 * 60_000) })) },
    organizationMembership: { findFirst: mockOrgMembershipFindFirst },
    member: { findMany: mockMemberFindMany, count: vi.fn(async () => 0) },
    payment: { groupBy: mockPaymentGroupBy },
    paymentReversal: { groupBy: mockPaymentReversalGroupBy },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/server/auth", () => ({
  getCurrentUser: vi.fn(),
}));

import { listMembers } from "@/lib/server/members";

const USER_ID = "b2198c2a-f96e-22da-cd1a-00222444be2e";
const ORG_ID = "c3298d3b-a07f-33eb-de2b-00333455cf3f";

/**
 * Regression test for the members-list status filter: the filter must be
 * derived from the member's LATEST membership. The old implementation
 * passed `memberships: { some: <status filter> }` to the database, so a
 * member whose old period had expired but whose renewed period is active
 * matched the EXPIRED filter. The database can only return the latest
 * period (take: 1, newest first) in these mocks, so the test pins both
 * halves: the query carries no `memberships.some` predicate, and the
 * returned items are filtered by the derived latest-period status.
 */
describe("listMembers membership-status filter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrgMembershipFindFirst.mockResolvedValue({
      userId: USER_ID,
      organizationId: ORG_ID,
      role: "OWNER",
    });
    mockPaymentGroupBy.mockResolvedValue([]);
    mockPaymentReversalGroupBy.mockResolvedValue([]);
    // Latest period is ACTIVE (expiry far in the future). Under the old
    // `some` filter this row would also have matched EXPIRED if any
    // earlier period had expired — the query predicate, not the row,
    // is what decided it.
    mockMemberFindMany.mockResolvedValue([
      {
        id: "member-1",
        name: "Renewed Member",
        phoneNumber: "9876543210",
        memberships: [
          {
            id: "membership-latest",
            plan: "SIX_MONTHS",
            startDate: new Date(Date.UTC(2026, 10, 1)),
            expiryDate: new Date(Date.UTC(2099, 0, 1)),
            fee: new Prisma.Decimal("6000"),
          },
        ],
      },
    ]);
  });

  it("does not filter by ANY membership period in the database query", async () => {
    await listMembers(USER_ID, { membershipStatus: "EXPIRED" });
    const where = mockMemberFindMany.mock.calls[0]?.[0].where;
    expect(where.organizationId).toBe(ORG_ID);
    expect(where.memberships).toBeUndefined();
  });

  it("excludes a member whose latest membership is ACTIVE from EXPIRED results", async () => {
    const result = await listMembers(USER_ID, { membershipStatus: "EXPIRED" });
    expect(result.total).toBe(0);
    expect(result.items).toEqual([]);
  });

  it("includes the same member in ACTIVE results", async () => {
    const result = await listMembers(USER_ID, { membershipStatus: "ACTIVE" });
    expect(result.total).toBe(1);
    expect(result.items[0]?.membershipStatus).toBe("ACTIVE");
  });

  it("combines membership and payment filters on the same latest period", async () => {
    const result = await listMembers(USER_ID, {
      membershipStatus: "ACTIVE",
      paymentStatus: "UNPAID",
    });
    expect(result.total).toBe(1);
    const excluded = await listMembers(USER_ID, {
      membershipStatus: "ACTIVE",
      paymentStatus: "PAID",
    });
    expect(excluded.total).toBe(0);
  });
});
