import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockChallengeFindFirst,
  mockChallengeCount,
  mockChallengeCreate,
  mockChallengeUpdateMany,
  mockExecuteRaw,
  mockTxExecuteRaw,
  mockTransaction,
  mockSendOtp,
} = vi.hoisted(() => ({
  mockChallengeFindFirst: vi.fn(),
  mockChallengeCount: vi.fn(),
  mockChallengeCreate: vi.fn(),
  mockChallengeUpdateMany: vi.fn(),
  mockExecuteRaw: vi.fn(),
  mockTxExecuteRaw: vi.fn(),
  mockTransaction: vi.fn(),
  mockSendOtp: vi.fn(),
}));

vi.mock("@/lib/server/db", () => ({
  db: {
    memberOtpChallenge: {
      findFirst: mockChallengeFindFirst,
      count: mockChallengeCount,
      create: mockChallengeCreate,
      updateMany: mockChallengeUpdateMany,
    },
    $executeRaw: mockExecuteRaw,
    $transaction: mockTransaction,
  },
}));

vi.mock("@/lib/server/logger", () => ({
  logServerEvent: vi.fn(),
}));

vi.mock("@/lib/server/apitxt-provider", () => ({
  apiTxtProvider: { sendOtp: mockSendOtp },
}));

import { logServerEvent } from "@/lib/server/logger";
import { computeOtpHash } from "@/lib/server/otp-crypto";
import {
  OTP_CHALLENGE_CLEANUP_MAX_BATCHES,
  OTP_MAX_VERIFY_ATTEMPTS,
  OtpRateLimitError,
  OtpVerificationError,
  cleanupExpiredOtpChallenges,
  issueChallenge,
  maybeCleanupExpiredOtpChallenges,
  otpChallengeRetentionCutoff,
  verifyChallenge,
} from "@/lib/server/otp-service";
import { SmsProviderError } from "@/lib/server/sms-provider";

const ORG_ID = "c3298d3b-a07f-33eb-de2b-00333455cf3f";
const PHONE = "9876543210";
const CHALLENGE_ID = "a12b3c4d-5e6f-47a8-b9c0-0a1b2c3d4e5f";
const SECRET = "test-otp-hmac-secret-0123456789abcdef";
const CORRECT_OTP = "123456";

function hashFor(otp: string, challengeId = CHALLENGE_ID, orgId = ORG_ID) {
  return computeOtpHash(SECRET, {
    organizationId: orgId,
    challengeId,
    phoneNumber: PHONE,
    otp,
  });
}

function pendingChallenge(overrides: Record<string, unknown> = {}) {
  return {
    id: CHALLENGE_ID,
    organizationId: ORG_ID,
    phoneNumber: PHONE,
    otpHash: hashFor(CORRECT_OTP),
    status: "PENDING",
    attempts: 0,
    expiresAt: new Date(Date.now() + 5 * 60_000),
    verifiedAt: null,
    ...overrides,
  };
}

/** No recent challenges, no counts — the happy-path rate-limit baseline. */
function mockNoRateLimits() {
  mockChallengeFindFirst.mockResolvedValue(null);
  mockChallengeCount.mockResolvedValue(0);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("MEMBER_OTP_HMAC_SECRET", SECRET);
  mockChallengeUpdateMany.mockResolvedValue({ count: 1 });
  mockExecuteRaw.mockResolvedValue(0);
  mockTxExecuteRaw.mockResolvedValue(1);
  // The transaction mock runs the callback against the same mocked
  // challenge surface the assertions inspect.
  mockTransaction.mockImplementation(
    async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        memberOtpChallenge: {
          findFirst: mockChallengeFindFirst,
          count: mockChallengeCount,
          create: mockChallengeCreate,
          updateMany: mockChallengeUpdateMany,
        },
        $executeRaw: mockTxExecuteRaw,
      }),
  );
  // The create mock echoes the service-generated id, as the real
  // database does when the row is inserted with an explicit id.
  mockChallengeCreate.mockImplementation(
    async (args: { data: { id: string } }) => ({ id: args.data.id }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("issueChallenge", () => {
  it("serializes on the advisory lock inside a transaction with an explicit timeout", async () => {
    mockNoRateLimits();
    mockSendOtp.mockResolvedValue(undefined);

    await issueChallenge({ organizationId: ORG_ID, phoneNumber: PHONE });

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockTransaction.mock.calls[0]?.[1]).toEqual({
      maxWait: 5_000,
      timeout: 20_000,
    });
    expect(mockTxExecuteRaw).toHaveBeenCalledTimes(1);
    const lockSql = (mockTxExecuteRaw.mock.calls[0]?.[0] as TemplateStringsArray).join("?");
    expect(lockSql).toContain("pg_advisory_xact_lock");
  });

  it("delivers an app-generated OTP, supersedes the old pending challenge, and persists only its digest", async () => {
    mockNoRateLimits();
    mockSendOtp.mockResolvedValue(undefined);

    const result = await issueChallenge({ organizationId: ORG_ID, phoneNumber: PHONE });

    // The provider received the phone and an application-generated
    // six-digit code — delivery only, no session comes back.
    expect(mockSendOtp).toHaveBeenCalledTimes(1);
    const [sentPhone, sentOtp] = mockSendOtp.mock.calls[0] as [string, string];
    expect(sentPhone).toBe(PHONE);
    expect(sentOtp).toMatch(/^[0-9]{6}$/);

    expect(mockChallengeUpdateMany).toHaveBeenCalledWith({
      where: { organizationId: ORG_ID, phoneNumber: PHONE, status: "PENDING" },
      data: { status: "SUPERSEDED" },
    });

    const createData = mockChallengeCreate.mock.calls[0]?.[0].data;
    expect(result).toEqual({ challengeId: createData.id });
    // The digest is the HMAC of the DELIVERED code, bound to this
    // challenge — recomputed independently here.
    expect(createData.otpHash).toBe(
      computeOtpHash(SECRET, {
        organizationId: ORG_ID,
        challengeId: createData.id,
        phoneNumber: PHONE,
        otp: sentOtp,
      }),
    );
    expect(createData).toMatchObject({
      organizationId: ORG_ID,
      phoneNumber: PHONE,
      status: "PENDING",
      attempts: 0,
    });
    expect(createData.expiresAt.getTime()).toBeGreaterThan(Date.now());
    // The challenge row must never carry the plaintext OTP.
    expect(createData).not.toHaveProperty("otp");
    expect(createData).not.toHaveProperty("code");
    expect(createData.otpHash).not.toBe(sentOtp);
    expect(createData.otpHash).not.toContain(sentOtp);
  });

  it("enforces the resend cooldown from the latest challenge", async () => {
    mockChallengeFindFirst.mockResolvedValue({ createdAt: new Date() });
    mockChallengeCount.mockResolvedValue(0);
    await expect(
      issueChallenge({ organizationId: ORG_ID, phoneNumber: PHONE }),
    ).rejects.toBeInstanceOf(OtpRateLimitError);
    expect(mockSendOtp).not.toHaveBeenCalled();
    expect(mockChallengeCreate).not.toHaveBeenCalled();
  });

  it("enforces the per-phone hourly request cap", async () => {
    mockChallengeFindFirst.mockResolvedValue(null);
    mockChallengeCount.mockImplementation(
      async (args: { where: Record<string, unknown> }) =>
        args.where.phoneNumber ? 5 : 0,
    );
    await expect(
      issueChallenge({ organizationId: ORG_ID, phoneNumber: PHONE }),
    ).rejects.toBeInstanceOf(OtpRateLimitError);
    expect(mockSendOtp).not.toHaveBeenCalled();
  });

  it("enforces the per-organization hourly request cap", async () => {
    mockChallengeFindFirst.mockResolvedValue(null);
    mockChallengeCount.mockImplementation(
      async (args: { where: Record<string, unknown> }) =>
        args.where.phoneNumber ? 0 : 100,
    );
    await expect(
      issueChallenge({ organizationId: ORG_ID, phoneNumber: PHONE }),
    ).rejects.toBeInstanceOf(OtpRateLimitError);
    expect(mockSendOtp).not.toHaveBeenCalled();
  });

  it("leaves no pending challenge behind and does not supersede when the provider call fails", async () => {
    mockNoRateLimits();
    mockSendOtp.mockRejectedValue(new SmsProviderError("PROVIDER_UNAVAILABLE"));
    await expect(
      issueChallenge({ organizationId: ORG_ID, phoneNumber: PHONE }),
    ).rejects.toBeInstanceOf(SmsProviderError);
    expect(mockChallengeCreate).not.toHaveBeenCalled();
    expect(mockChallengeUpdateMany).not.toHaveBeenCalled();
  });

  it("sends nothing when the HMAC secret is missing or too short", async () => {
    mockNoRateLimits();
    vi.stubEnv("MEMBER_OTP_HMAC_SECRET", "");
    const missing = await issueChallenge({
      organizationId: ORG_ID,
      phoneNumber: PHONE,
    }).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(SmsProviderError);
    expect((missing as SmsProviderError).code).toBe("NOT_CONFIGURED");

    vi.stubEnv("MEMBER_OTP_HMAC_SECRET", "too-short");
    const short = await issueChallenge({
      organizationId: ORG_ID,
      phoneNumber: PHONE,
    }).catch((e: unknown) => e);
    expect(short).toBeInstanceOf(SmsProviderError);
    expect((short as SmsProviderError).code).toBe("NOT_CONFIGURED");

    expect(mockSendOtp).not.toHaveBeenCalled();
    expect(mockChallengeCreate).not.toHaveBeenCalled();
    expect(mockChallengeUpdateMany).not.toHaveBeenCalled();
  });
});

describe("verifyChallenge", () => {
  it("marks the challenge VERIFIED on the correct OTP, without any provider call", async () => {
    mockChallengeFindFirst.mockResolvedValue(pendingChallenge());

    const result = await verifyChallenge({
      organizationId: ORG_ID,
      challengeId: CHALLENGE_ID,
      otp: CORRECT_OTP,
    });
    expect(result).toEqual({ verified: true, phoneNumber: PHONE });
    // Verification is purely local in the new model.
    expect(mockSendOtp).not.toHaveBeenCalled();
    expect(mockChallengeUpdateMany).toHaveBeenCalledWith({
      where: { id: CHALLENGE_ID, status: "PENDING" },
      data: { status: "VERIFIED", verifiedAt: expect.any(Date) },
    });
  });

  it("looks the challenge up tenant-scoped (id + organization)", async () => {
    mockChallengeFindFirst.mockResolvedValue(null);
    await expect(
      verifyChallenge({
        organizationId: "another-org",
        challengeId: CHALLENGE_ID,
        otp: CORRECT_OTP,
      }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
    expect(mockChallengeFindFirst).toHaveBeenCalledWith({
      where: { id: CHALLENGE_ID, organizationId: "another-org" },
    });
  });

  it("fails generically when the digest was bound to another organization", async () => {
    mockChallengeFindFirst.mockResolvedValue(
      pendingChallenge({ otpHash: hashFor(CORRECT_OTP, CHALLENGE_ID, "another-org") }),
    );
    await expect(
      verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: CORRECT_OTP }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
  });

  it("records a wrong OTP with one atomic conditional increment", async () => {
    mockChallengeFindFirst
      .mockResolvedValueOnce(pendingChallenge({ attempts: 1 }))
      .mockResolvedValue({ attempts: 2, status: "PENDING" });
    await expect(
      verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: "000000" }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
    expect(mockChallengeUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockChallengeUpdateMany).toHaveBeenCalledWith({
      where: {
        id: CHALLENGE_ID,
        status: "PENDING",
        attempts: { lt: OTP_MAX_VERIFY_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
  });

  it("locks the challenge when the atomic increment lands on the maximum", async () => {
    mockChallengeFindFirst
      .mockResolvedValueOnce(pendingChallenge({ attempts: OTP_MAX_VERIFY_ATTEMPTS - 1 }))
      .mockResolvedValue({ attempts: OTP_MAX_VERIFY_ATTEMPTS, status: "PENDING" });
    await expect(
      verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: "000000" }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
    expect(mockChallengeUpdateMany).toHaveBeenCalledWith({
      where: {
        id: CHALLENGE_ID,
        status: "PENDING",
        attempts: { gte: OTP_MAX_VERIFY_ATTEMPTS },
      },
      data: { status: "LOCKED" },
    });
  });

  it("records nothing when concurrent attempts already exhausted the budget", async () => {
    mockChallengeFindFirst.mockResolvedValue(pendingChallenge({ attempts: 2 }));
    mockChallengeUpdateMany.mockResolvedValue({ count: 0 });
    await expect(
      verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: "000000" }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
    // Only the failed increment was attempted — no lock write, no
    // second increment.
    expect(mockChallengeUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("locks a PENDING challenge whose attempts are already at the maximum", async () => {
    mockChallengeFindFirst.mockResolvedValue(
      pendingChallenge({ attempts: OTP_MAX_VERIFY_ATTEMPTS }),
    );
    await expect(
      verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: CORRECT_OTP }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
    expect(mockChallengeUpdateMany).toHaveBeenCalledWith({
      where: { id: CHALLENGE_ID, status: "PENDING" },
      data: { status: "LOCKED" },
    });
  });

  it("rejects an expired challenge and marks it EXPIRED", async () => {
    mockChallengeFindFirst.mockResolvedValue(
      pendingChallenge({ expiresAt: new Date(Date.now() - 1_000) }),
    );
    await expect(
      verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: CORRECT_OTP }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
    expect(mockChallengeUpdateMany).toHaveBeenCalledWith({
      where: { id: CHALLENGE_ID, status: "PENDING" },
      data: { status: "EXPIRED" },
    });
  });

  it("rejects non-PENDING challenges (single-use, superseded, locked)", async () => {
    for (const status of ["VERIFIED", "SUPERSEDED", "LOCKED", "EXPIRED"]) {
      mockChallengeFindFirst.mockResolvedValue(pendingChallenge({ status }));
      await expect(
        verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: CORRECT_OTP }),
      ).rejects.toBeInstanceOf(OtpVerificationError);
    }
    expect(mockChallengeUpdateMany).not.toHaveBeenCalled();
  });

  it("fails generically for a challenge with a missing digest (legacy row)", async () => {
    mockChallengeFindFirst.mockResolvedValue(pendingChallenge({ otpHash: null }));
    await expect(
      verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: CORRECT_OTP }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
  });

  it("fails generically for a challenge with a malformed digest", async () => {
    mockChallengeFindFirst.mockResolvedValue(pendingChallenge({ otpHash: "zz-not-hex" }));
    await expect(
      verifyChallenge({ organizationId: ORG_ID, challengeId: CHALLENGE_ID, otp: CORRECT_OTP }),
    ).rejects.toBeInstanceOf(OtpVerificationError);
  });

  it("fails closed with the configuration error when the HMAC secret is unavailable", async () => {
    mockChallengeFindFirst.mockResolvedValue(pendingChallenge());
    vi.stubEnv("MEMBER_OTP_HMAC_SECRET", "");
    const error = await verifyChallenge({
      organizationId: ORG_ID,
      challengeId: CHALLENGE_ID,
      otp: CORRECT_OTP,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SmsProviderError);
    expect((error as SmsProviderError).code).toBe("NOT_CONFIGURED");
    // No attempt consumed and no state change on a configuration failure.
    expect(mockChallengeUpdateMany).not.toHaveBeenCalled();
  });
});

describe("otpChallengeRetentionCutoff", () => {
  it("is seven days before now, at the same time of day", () => {
    expect(otpChallengeRetentionCutoff(new Date("2026-11-27T12:00:00.000Z"))).toEqual(
      new Date("2026-11-20T12:00:00.000Z"),
    );
  });
});

describe("cleanupExpiredOtpChallenges", () => {
  it("deletes only rows older than the cutoff, in one batch when few match", async () => {
    mockExecuteRaw.mockResolvedValue(3);

    const result = await cleanupExpiredOtpChallenges({
      now: new Date("2026-11-27T12:00:00.000Z"),
    });

    expect(result).toEqual({ deleted: 3, batches: 1 });
    expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
    const sql = (mockExecuteRaw.mock.calls[0]?.[0] as TemplateStringsArray).join("?");
    expect(sql).toContain('DELETE FROM "member_otp_challenges"');
    expect(sql).toContain('"created_at" <');
    expect(sql).toContain("LIMIT");
    // The cutoff bound to the query is the 7-day retention cutoff.
    const values = mockExecuteRaw.mock.calls[0]?.slice(1) as unknown[];
    expect(values[0]).toEqual(new Date("2026-11-20T12:00:00.000Z"));
    expect(values[1]).toBe(1_000);
  });

  it("keeps deleting full batches until a short batch ends the run", async () => {
    mockExecuteRaw
      .mockResolvedValueOnce(1_000)
      .mockResolvedValueOnce(1_000)
      .mockResolvedValueOnce(250);

    const result = await cleanupExpiredOtpChallenges({
      now: new Date("2026-11-27T12:00:00.000Z"),
    });

    expect(result).toEqual({ deleted: 2_250, batches: 3 });
    expect(mockExecuteRaw).toHaveBeenCalledTimes(3);
  });

  it("caps one run at the maximum batch count", async () => {
    mockExecuteRaw.mockResolvedValue(1_000);

    const result = await cleanupExpiredOtpChallenges({
      now: new Date("2026-11-27T12:00:00.000Z"),
    });

    expect(result).toEqual({
      deleted: 1_000 * OTP_CHALLENGE_CLEANUP_MAX_BATCHES,
      batches: OTP_CHALLENGE_CLEANUP_MAX_BATCHES,
    });
    expect(mockExecuteRaw).toHaveBeenCalledTimes(OTP_CHALLENGE_CLEANUP_MAX_BATCHES);
  });
});

describe("maybeCleanupExpiredOtpChallenges", () => {
  // The hourly guard is module-level, so each test here uses its own
  // far-apart base time instead of sharing one.
  it("runs at most once per hour per process", async () => {
    const t0 = new Date("2026-11-27T00:00:00.000Z");
    mockExecuteRaw.mockResolvedValue(2);

    await maybeCleanupExpiredOtpChallenges(t0);
    await maybeCleanupExpiredOtpChallenges(new Date(t0.getTime() + 30 * 60_000));
    expect(mockExecuteRaw).toHaveBeenCalledTimes(1);

    await maybeCleanupExpiredOtpChallenges(new Date(t0.getTime() + 61 * 60_000));
    expect(mockExecuteRaw).toHaveBeenCalledTimes(2);
  });

  it("logs completion when rows were deleted and stays silent when none were", async () => {
    const t0 = new Date("2026-12-01T00:00:00.000Z");
    mockExecuteRaw.mockResolvedValue(5);
    await maybeCleanupExpiredOtpChallenges(t0);
    expect(logServerEvent).toHaveBeenCalledWith({
      level: "info",
      event: "otp_challenge_cleanup_completed",
      boundary: "otp:request",
    });

    vi.clearAllMocks();
    mockExecuteRaw.mockResolvedValue(0);
    await maybeCleanupExpiredOtpChallenges(new Date(t0.getTime() + 61 * 60_000));
    expect(logServerEvent).not.toHaveBeenCalled();
  });

  it("never throws: a failing cleanup is logged and forgotten", async () => {
    const t0 = new Date("2026-12-02T00:00:00.000Z");
    mockExecuteRaw.mockRejectedValue(new Error("database down"));

    await expect(maybeCleanupExpiredOtpChallenges(t0)).resolves.toBeUndefined();
    expect(logServerEvent).toHaveBeenCalledWith({
      level: "warn",
      event: "otp_challenge_cleanup_failed",
      boundary: "otp:request",
    });
  });
});
