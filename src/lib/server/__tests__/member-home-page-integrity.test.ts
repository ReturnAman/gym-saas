import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

const HOME = read("src/app/member/page.tsx");

/**
 * Member home page coherence (Phase 14C Slice 4, Unit 2): the home
 * must scope everything through the verified member session, show
 * only existing member-scoped data (greeting, membership status and
 * days remaining, payment status, open session, recent visits), and
 * carry no placeholder or engagement content. The signed-out branch
 * stays ungated and a restricted gym still redirects to the
 * restricted notice.
 */
describe("member home scoping", () => {
  it("resolves the session through the nullable context lookup", () => {
    expect(HOME).toMatch(/getMemberContext\(\)/);
    expect(HOME).toMatch(/from "@\/lib\/server\/member-session"/);
    expect(HOME).not.toMatch(/requireEntitledMemberContext/);
    expect(HOME).not.toMatch(/requireMemberContext/);
  });

  it("redirects a restricted gym to the restricted notice", () => {
    expect(HOME).toMatch(/getOrganizationSubscription\(organization\.id\)/);
    expect(HOME).toMatch(/isOperationsState/);
    expect(HOME).toMatch(/resolveEffectiveState/);
    expect(HOME).toMatch(/redirect\("\/member\/restricted"\)/);
  });

  it("reads the membership summary through the claim scope", () => {
    expect(HOME).toMatch(/memberClaimScope\(context\)/);
    expect(HOME).toMatch(/getOwnMembershipSummary\(scope\)/);
  });

  it("reads attendance through the context with the 30-day scope", () => {
    expect(HOME).toMatch(/getOwnAttendancePage\(context, 30\)/);
  });

  it("accepts no client-supplied scoping input at all", () => {
    expect(HOME).not.toMatch(/searchParams/);
    expect(HOME).not.toMatch(/organizationId/);
    expect(HOME).not.toMatch(/memberId/);
    expect(HOME).not.toMatch(/userId/);
  });
});

describe("member home content", () => {
  it("greets the member by name", () => {
    expect(HOME).toMatch(/Hi, \{member\.name\}/);
  });

  it("shows membership status, days remaining, and payment status from the summary", () => {
    expect(HOME).toMatch(/MEMBERSHIP_STATUS_LABELS\[summary\.membershipStatus\]/);
    expect(HOME).toMatch(/PAYMENT_STATUS_LABELS\[summary\.paymentStatus\]/);
    expect(HOME).toMatch(/PLAN_LABELS\[summary\.plan\]/);
    expect(HOME).toMatch(/formatDate\(new Date\(summary\.expiryDate\)\)/);
    expect(HOME).toMatch(/Days remaining/);
    // Days remaining counts whole UTC days the same way the status
    // is derived, and never goes negative.
    expect(HOME).toMatch(/startOfUtcDay/);
    expect(HOME).toMatch(/Math\.max\(0, diffDays\)/);
  });

  it("shows money only as the payment status label, never as amounts", () => {
    expect(HOME).not.toMatch(/formatInr/);
    expect(HOME).not.toMatch(/feePaise/);
    expect(HOME).not.toMatch(/paidPaise/);
    expect(HOME).not.toMatch(/outstandingPaise/);
  });

  it("shows the open session in its dedicated section", () => {
    expect(HOME).toMatch(/You&apos;re in the gym/);
    expect(HOME).toMatch(/formatKolkataDateTime\(openSession\.checkInAt\)/);
  });

  it("shows up to five other recent visits without repeating the open session", () => {
    // The open session is removed from the list by id, so the same
    // visit never appears both as the dedicated message and in the
    // list; the 30-day query itself is unchanged.
    expect(HOME).toMatch(
      /\.filter\(\(session\) => session\.id !== openSession\?\.id\)/,
    );
    expect(HOME).toMatch(/slice\(0, RECENT_VISITS_COUNT\)/);
    expect(HOME).toMatch(/RECENT_VISITS_COUNT = 5/);
    expect(HOME).toMatch(/formatKolkataDate\(session\.checkInAt\)/);
    expect(HOME).toMatch(/formatKolkataTime\(session\.checkInAt\)/);
    expect(HOME).toMatch(/attendanceSourceLabel\(session\.source\)/);
  });

  it("links the Check in action, payments, and the full attendance history", () => {
    expect(HOME).toMatch(/href="\/member\/check-in"/);
    expect(HOME).toMatch(/href="\/member\/payments"/);
    expect(HOME).toMatch(/href="\/member\/attendance"/);
  });

  it("carries no placeholder or engagement content", () => {
    expect(HOME).not.toMatch(/streak/i);
    expect(HOME).not.toMatch(/challenge/i);
    expect(HOME).not.toMatch(/percentage/i);
    expect(HOME).not.toMatch(/occupancy/i);
    expect(HOME).not.toMatch(/announcement/i);
  });

  it("does not carry the profile's identity and session details", () => {
    expect(HOME).not.toMatch(/Session expires/);
    expect(HOME).not.toMatch(/<dt>Phone<\/dt>/);
    expect(HOME).not.toMatch(/<dt>Role<\/dt>/);
  });
});

describe("member home states", () => {
  it("keeps the signed-out branch generic with a scan link", () => {
    expect(HOME).toMatch(/No active member session/);
    expect(HOME).toMatch(/href="\/member\/scan"/);
  });

  it("shows the no-membership state without inventing a membership", () => {
    expect(HOME).toMatch(/don&apos;t have a membership at this gym yet/);
  });

  it("shows the approved expired message for an expired membership", () => {
    expect(HOME).toMatch(/summary\.membershipStatus === "EXPIRED"/);
    // The expired notice is exactly the approved message, with no
    // prefix, rendered in the attention notice (Unit 5 polish).
    expect(HOME).toMatch(
      /<p className=\{shellStyles\.notice\}>Please see the front desk\.<\/p>/,
    );
    expect(HOME).not.toMatch(/Your membership has expired/);
  });
});
