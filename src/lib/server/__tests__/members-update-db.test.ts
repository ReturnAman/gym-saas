import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/lib/server/db";
import {
  MemberAuthorizationError,
  MemberNotFoundError,
  updateMember,
} from "@/lib/server/members";
import { SubscriptionRestrictedError } from "@/lib/server/subscriptions";

/**
 * updateMember — database tests (disposable database only;
 * scripts/run-db-tests.mjs sets RUN_DB_TESTS=true and a test
 * DATABASE_URL). Exercises the real transaction path: the actor's
 * membership row is locked FOR UPDATE and the role re-derived, and
 * entitlement is re-asserted inside the transaction, so a demotion
 * or suspension landing between the pre-checks and the write is
 * denied instead of editing.
 *
 * What this suite proves, and what it does not: the lock test below
 * proves the actor-revalidation ordering deterministically — the
 * demotion commits while the update is blocked on the actor row, and
 * the update still reads the demoted role. The entitlement re-read
 * is a plain read through the transaction client (the shared
 * assertOperationsAllowedInTransaction convention), so a suspension
 * that commits after that read but before the transaction commits
 * would not be observed; the suspended-before-call test proves the
 * re-read runs, and the residual window is documented in
 * docs/20-CURRENT-STATE.md, not claimed away.
 */

const RUN = process.env.RUN_DB_TESTS === "true";
const RUN_ID = randomUUID().slice(0, 8);
let seq = 0;

function nextSeq(): number {
  seq += 1;
  return seq;
}

interface SeededGym {
  orgId: string;
  ownerUserId: string;
}

async function seedGym(tag: string): Promise<SeededGym> {
  const n = nextSeq();
  const owner = await db.user.create({
    data: { clerkUserId: `clerk_update_${RUN_ID}_${tag}_${n}` },
  });
  const org = await db.organization.create({
    data: { name: `Update ${tag} ${RUN_ID}-${n}` },
  });
  await db.organizationMembership.create({
    data: { userId: owner.id, organizationId: org.id, role: "OWNER" },
  });
  await db.organizationSubscription.create({
    data: { organizationId: org.id, trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60_000) },
  });
  return { orgId: org.id, ownerUserId: owner.id };
}

async function seedMember(orgId: string): Promise<string> {
  const n = nextSeq();
  const member = await db.member.create({
    data: {
      organizationId: orgId,
      name: `Update Member ${RUN_ID}-${n}`,
      phoneNumber: `98${String(10_000_000 + n * 17 + (Date.now() % 1000))}`,
    },
    select: { id: true },
  });
  return member.id;
}

async function readMember(memberId: string) {
  return db.member.findUniqueOrThrow({
    where: { id: memberId },
    select: { name: true, phoneNumber: true },
  });
}

describe.skipIf(!RUN)("updateMember (database)", () => {
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await db.$queryRaw`SELECT 1`;
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await db.organization.deleteMany({
        where: { id: { in: createdOrgIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await db.$disconnect();
  });

  it("updates name and phone for an OWNER on a live trial", async () => {
    const gym = await seedGym("happy");
    createdOrgIds.push(gym.orgId);
    createdUserIds.push(gym.ownerUserId);
    const memberId = await seedMember(gym.orgId);

    await updateMember(gym.ownerUserId, memberId, {
      name: "Renamed Member",
      phoneNumber: "9000000011",
    });

    const after = await readMember(memberId);
    expect(after.name).toBe("Renamed Member");
    expect(after.phoneNumber).toBe("9000000011");
  });

  it("a suspended gym cannot update, writing nothing", async () => {
    const gym = await seedGym("suspended");
    createdOrgIds.push(gym.orgId);
    createdUserIds.push(gym.ownerUserId);
    const memberId = await seedMember(gym.orgId);
    const before = await readMember(memberId);

    await db.organizationSubscription.update({
      where: { organizationId: gym.orgId },
      data: { suspendedAt: new Date() },
    });

    await expect(
      updateMember(gym.ownerUserId, memberId, {
        name: "Should Not Land",
        phoneNumber: "9000000022",
      }),
    ).rejects.toBeInstanceOf(SubscriptionRestrictedError);
    expect(await readMember(memberId)).toEqual(before);
  });

  it("a demotion that commits while the update waits on the actor lock is denied", async () => {
    const gym = await seedGym("demotion");
    createdOrgIds.push(gym.orgId);
    createdUserIds.push(gym.ownerUserId);
    const memberId = await seedMember(gym.orgId);
    const before = await readMember(memberId);

    // Hold the actor's membership row locked, exactly as a revocation
    // in flight would, then demote and commit. The update starts only
    // after the lock is held, so its own FOR UPDATE read can only run
    // after the demotion commits — and must see TRAINER.
    let release!: () => void;
    let locked!: () => void;
    const lockedPromise = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const releasePromise = new Promise<void>((resolve) => {
      release = resolve;
    });
    const locker = db.$transaction(async (lockTx) => {
      await lockTx.$executeRaw`
        SELECT id FROM organization_memberships
        WHERE user_id = ${gym.ownerUserId} AND organization_id = ${gym.orgId}
        FOR UPDATE
      `;
      locked();
      await releasePromise;
      await lockTx.organizationMembership.updateMany({
        where: { userId: gym.ownerUserId, organizationId: gym.orgId },
        data: { role: "TRAINER" },
      });
    });
    await lockedPromise;

    // The pre-checks still see OWNER (plain reads); the update blocks
    // on the actor lock inside its transaction.
    const attempt = updateMember(gym.ownerUserId, memberId, {
      name: "Should Not Land",
      phoneNumber: "9000000033",
    });
    // Let the attempt reach the lock, then let the demotion commit.
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    await locker;
    await expect(attempt).rejects.toBeInstanceOf(MemberAuthorizationError);
    expect(await readMember(memberId)).toEqual(before);
  });

  it("a cross-org member id is an indistinguishable not-found and writes nothing", async () => {
    const gymA = await seedGym("cross-a");
    const gymB = await seedGym("cross-b");
    createdOrgIds.push(gymA.orgId, gymB.orgId);
    createdUserIds.push(gymA.ownerUserId, gymB.ownerUserId);
    const memberB = await seedMember(gymB.orgId);
    const before = await readMember(memberB);

    await expect(
      updateMember(gymA.ownerUserId, memberB, {
        name: "Should Not Land",
        phoneNumber: "9000000044",
      }),
    ).rejects.toBeInstanceOf(MemberNotFoundError);
    expect(await readMember(memberB)).toEqual(before);
  });
});
