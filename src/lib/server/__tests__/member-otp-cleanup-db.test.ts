import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * OTP challenge cleanup + join-intent organization check against
 * PostgreSQL (skipped unless RUN_DB_TESTS=true).
 *
 * Exercises the real-database behavior the unit mocks cannot:
 * - cleanupExpiredOtpChallenges deletes rows older than the 7-day
 *   retention cutoff in every status (PENDING past TTL, VERIFIED past
 *   the 5-minute consume window, and terminal EXPIRED / SUPERSEDED /
 *   LOCKED) and keeps younger rows.
 * - A join-intent OTP request for a gym that does not exist returns a
 *   synthetic challenge id, dispatches no SMS, and writes no challenge
 *   row (before the fix, issuance sent a real SMS and then failed the
 *   challenge insert on the organization foreign key).
 * - The two migration indexes exist
 *   (member_otp_challenges_organization_id_created_at_idx for the
 *   per-gym hourly issuance count, member_otp_challenges_created_at_idx
 *   for the cleanup delete).
 *
 * APITxT is mocked at the provider boundary; no SMS is sent.
 */
const runDbTests = process.env.RUN_DB_TESTS === "true";

const { mockSendOtp, sentOtps } = vi.hoisted(() => ({
  mockSendOtp: vi.fn(),
  sentOtps: [] as Array<{ phoneNumber: string; otp: string }>,
}));

vi.mock("@/lib/server/apitxt-provider", () => ({
  apiTxtProvider: { sendOtp: mockSendOtp },
}));

import { db } from "@/lib/server/db";
import { requestMemberOtp } from "@/lib/server/member-auth";
import {
  OTP_CHALLENGE_RETENTION_DAYS,
  cleanupExpiredOtpChallenges,
} from "@/lib/server/otp-service";

const TEST_SECRET = "test-otp-hmac-secret-0123456789abcdef0123456789abcdef";

const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let phoneSeq = 9600;
function nextPhone(): string {
  phoneSeq += 1;
  return `98${String(phoneSeq).padStart(8, "0")}`;
}

/** Organizations this suite created; cleanup is scoped to these ids. */
const createdOrgIds: string[] = [];

async function cleanupSuiteData(): Promise<void> {
  // The DB suites share one database across parallel workers, so
  // cleanup must never touch another suite's rows (the repo pattern).
  if (createdOrgIds.length === 0) return;
  const scope = { organizationId: { in: createdOrgIds } };
  await db.memberOtpChallenge.deleteMany({ where: scope });
  await db.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
}

async function seedGym(tag: string): Promise<{ id: string }> {
  const suffix = `${tag}-${Math.random().toString(36).slice(2, 10)}`;
  const org = await db.organization.create({
    data: { name: `OTP Cleanup Gym ${suffix}` },
    select: { id: true },
  });
  createdOrgIds.push(org.id);
  return org;
}

describe.skipIf(!runDbTests)("member OTP challenge cleanup against PostgreSQL", () => {
  beforeAll(() => {
    vi.stubEnv("MEMBER_OTP_HMAC_SECRET", TEST_SECRET);
  });

  afterAll(async () => {
    await cleanupSuiteData();
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    sentOtps.length = 0;
    mockSendOtp.mockReset();
    mockSendOtp.mockImplementation(
      async (phoneNumber: string, otp: string) => {
        sentOtps.push({ phoneNumber, otp });
      },
    );
    await cleanupSuiteData();
  });

  it("deletes 8-day-old rows in every status and keeps younger rows", async () => {
    const org = await seedGym("RET");
    const oldCreatedAt = new Date(
      Date.now() - (OTP_CHALLENGE_RETENTION_DAYS + 1) * 24 * 60 * 60_000,
    );
    const youngCreatedAt = new Date(
      Date.now() - (OTP_CHALLENGE_RETENTION_DAYS - 1) * 24 * 60 * 60_000,
    );

    // One old row per status: PENDING is past its 5-minute TTL,
    // VERIFIED is past its 5-minute consume window, the rest are
    // terminal — all dead, all deletable.
    for (const status of [
      "PENDING",
      "VERIFIED",
      "EXPIRED",
      "SUPERSEDED",
      "LOCKED",
    ] as const) {
      await db.memberOtpChallenge.create({
        data: {
          organizationId: org.id,
          phoneNumber: nextPhone(),
          otpHash: "a".repeat(64),
          status,
          attempts: 0,
          expiresAt: new Date(oldCreatedAt.getTime() + 5 * 60_000),
          verifiedAt: status === "VERIFIED" ? oldCreatedAt : null,
          createdAt: oldCreatedAt,
        },
      });
    }
    // Young rows that must survive: a fresh PENDING and a 6-day-old
    // PENDING (inside retention, even though past TTL — retention is
    // by created_at age only).
    const youngPhones = [nextPhone(), nextPhone()];
    await db.memberOtpChallenge.create({
      data: {
        organizationId: org.id,
        phoneNumber: youngPhones[0]!,
        otpHash: "b".repeat(64),
        status: "PENDING",
        attempts: 0,
        expiresAt: new Date(Date.now() + 5 * 60_000),
      },
    });
    await db.memberOtpChallenge.create({
      data: {
        organizationId: org.id,
        phoneNumber: youngPhones[1]!,
        otpHash: "b".repeat(64),
        status: "PENDING",
        attempts: 0,
        expiresAt: new Date(youngCreatedAt.getTime() + 5 * 60_000),
        createdAt: youngCreatedAt,
      },
    });

    const result = await cleanupExpiredOtpChallenges();
    expect(result).toEqual({ deleted: 5, batches: 1 });

    const remaining = await db.memberOtpChallenge.findMany({
      where: { organizationId: org.id },
      select: { phoneNumber: true },
    });
    expect(remaining.map((r) => r.phoneNumber).sort()).toEqual(
      [...youngPhones].sort(),
    );
  });

  it("returns a synthetic challenge and sends nothing for join intent against a missing gym", async () => {
    const missingOrgId = randomUUID();
    const phone = nextPhone();

    const result = await requestMemberOtp({
      organizationId: missingOrgId,
      phoneNumber: phone,
      intent: "join",
    });

    expect(result.challengeId).toMatch(UUID_SHAPE);
    expect(mockSendOtp).not.toHaveBeenCalled();
    expect(sentOtps).toHaveLength(0);
    await expect(
      db.memberOtpChallenge.count({ where: { organizationId: missingOrgId } }),
    ).resolves.toBe(0);
  });

  it("has the indexes the issuance count and the cleanup delete need", async () => {
    const rows = await db.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'member_otp_challenges'
        AND indexname IN (
          'member_otp_challenges_organization_id_created_at_idx',
          'member_otp_challenges_created_at_idx'
        )`;
    expect(rows.map((r) => r.indexname).sort()).toEqual([
      "member_otp_challenges_created_at_idx",
      "member_otp_challenges_organization_id_created_at_idx",
    ]);
  });
});
