import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

const PAGE = read("src/app/member/membership/page.tsx");

/**
 * Member membership page coherence (Phase 14C Slice 4, Unit 3): the
 * page must follow the payments page's entitlement pattern, read
 * the summary through the claim scope, and show only the
 * membership and its payment status — money amounts and the claim
 * workflow stay on the payments page.
 */
describe("member membership page scoping", () => {
  it("requires the entitled member session context", () => {
    expect(PAGE).toMatch(/requireEntitledMemberContext/);
    expect(PAGE).toMatch(/from "@\/lib\/server\/subscriptions"/);
    expect(PAGE).not.toMatch(/getMemberContext\(\)/);
  });

  it("translates the session into a claim scope in exactly one place", () => {
    expect(PAGE).toMatch(/memberClaimScope\(context\)/);
  });

  it("reads only through the scope-taking summary function", () => {
    expect(PAGE).toMatch(/getOwnMembershipSummary\(scope\)/);
  });

  it("accepts no client-supplied scoping input at all", () => {
    expect(PAGE).not.toMatch(/searchParams/);
    expect(PAGE).not.toMatch(/organizationId/);
    expect(PAGE).not.toMatch(/memberId/);
    expect(PAGE).not.toMatch(/userId/);
  });

  it("never touches the Clerk path", () => {
    expect(PAGE).not.toMatch(/@clerk/);
    expect(PAGE).not.toContain("getCurrentUser");
    expect(PAGE).not.toContain("requireCurrentUser");
    expect(PAGE).not.toContain("requireOrganizationContext");
  });
});

describe("member membership page content", () => {
  it("shows plan, status, validity dates, days remaining, and payment status", () => {
    expect(PAGE).toMatch(/PLAN_LABELS\[summary\.plan\]/);
    expect(PAGE).toMatch(/MEMBERSHIP_STATUS_LABELS\[summary\.membershipStatus\]/);
    expect(PAGE).toMatch(/PAYMENT_STATUS_LABELS\[summary\.paymentStatus\]/);
    expect(PAGE).toMatch(/formatDate\(new Date\(summary\.startDate\)\)/);
    expect(PAGE).toMatch(/formatDate\(new Date\(summary\.expiryDate\)\)/);
    expect(PAGE).toMatch(/Days remaining/);
    // Days remaining counts whole UTC days the same way the status
    // is derived, and never goes negative.
    expect(PAGE).toMatch(/startOfUtcDay/);
    expect(PAGE).toMatch(/Math\.max\(0, diffDays\)/);
  });

  it("shows money only as the payment status label, never as amounts", () => {
    expect(PAGE).not.toMatch(/formatInr/);
    expect(PAGE).not.toMatch(/feePaise/);
    expect(PAGE).not.toMatch(/paidPaise/);
    expect(PAGE).not.toMatch(/outstandingPaise/);
  });

  it("does not duplicate the payment-claim workflow", () => {
    expect(PAGE).not.toMatch(/ClaimForm/);
    expect(PAGE).not.toMatch(/\/api\/member-payments\/claims/);
    expect(PAGE).not.toMatch(/Tell the gym you paid/);
  });

  it("links to payments for the money details and back to home", () => {
    expect(PAGE).toMatch(/href="\/member\/payments"/);
    expect(PAGE).toMatch(/href="\/member"/);
  });

  it("carries no placeholder or engagement content", () => {
    expect(PAGE).not.toMatch(/streak/i);
    expect(PAGE).not.toMatch(/challenge/i);
    expect(PAGE).not.toMatch(/percentage/i);
    expect(PAGE).not.toMatch(/occupancy/i);
    expect(PAGE).not.toMatch(/announcement/i);
  });
});

describe("member membership page states", () => {
  it("keeps the unlinked-member branch generic", () => {
    expect(PAGE).toMatch(/We couldn&apos;t load your member record/);
  });

  it("shows the no-membership state without inventing a membership", () => {
    expect(PAGE).toMatch(/don&apos;t have a membership at this gym yet/);
  });

  it("shows the approved expired message for an expired membership", () => {
    expect(PAGE).toMatch(/summary\.membershipStatus === "EXPIRED"/);
    // The expired notice is exactly the approved message, with no
    // prefix, rendered in the attention notice (Unit 5 polish).
    expect(PAGE).toMatch(
      /<p className=\{shellStyles\.notice\}>Please see the front desk\.<\/p>/,
    );
    expect(PAGE).not.toMatch(/Your membership has expired/);
  });
});
