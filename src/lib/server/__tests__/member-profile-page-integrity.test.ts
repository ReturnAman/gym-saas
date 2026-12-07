import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

const PAGE = read("src/app/member/profile/page.tsx");
const BUTTON = read("src/app/member/profile/sign-out-button.tsx");

/**
 * Member profile page coherence (Phase 14C Slice 4, Unit 4): the
 * page must follow the payments page's entitlement pattern, show
 * only the identity and session details already in the member
 * context, and sign out through the existing logout endpoint —
 * nothing else. There is no profile editing, no gym switching,
 * and no money here.
 */
describe("member profile page scoping", () => {
  it("requires the entitled member session context", () => {
    expect(PAGE).toMatch(/requireEntitledMemberContext/);
    expect(PAGE).toMatch(/from "@\/lib\/server\/subscriptions"/);
    expect(PAGE).not.toMatch(/getMemberContext\(\)/);
  });

  it("reads only the context's own member, membership, organization, and session", () => {
    expect(PAGE).toMatch(/member\.name/);
    expect(PAGE).toMatch(/member\.phoneNumber/);
    expect(PAGE).toMatch(/membership\.role/);
    expect(PAGE).toMatch(
      /formatKolkataDateTime\(session\.expiresAt\.toISOString\(\)\)/,
    );
    expect(PAGE).toMatch(/organization\.name/);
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

describe("member profile page content", () => {
  it("keeps the unlinked-member branch generic", () => {
    expect(PAGE).toMatch(/We couldn&apos;t load your member record/);
  });

  it("shows no membership, attendance, or financial information", () => {
    expect(PAGE).not.toMatch(/getOwnMembershipSummary/);
    expect(PAGE).not.toMatch(/getOwnAttendancePage/);
    expect(PAGE).not.toMatch(/getOwnOpenSession/);
    expect(PAGE).not.toMatch(/PLAN_LABELS/);
    expect(PAGE).not.toMatch(/PAYMENT_STATUS_LABELS/);
    expect(PAGE).not.toMatch(/formatInr/);
    expect(PAGE).not.toMatch(/feePaise/);
    expect(PAGE).not.toMatch(/paidPaise/);
    expect(PAGE).not.toMatch(/outstandingPaise/);
  });

  it("shows no invented profile fields, editing, or gym switching", () => {
    expect(PAGE).not.toMatch(/email/i);
    expect(PAGE).not.toMatch(/address/i);
    expect(PAGE).not.toMatch(/Edit profile/i);
    expect(PAGE).not.toMatch(/switch/i);
    expect(PAGE).not.toMatch(/announcement/i);
  });

  it("links back to home", () => {
    expect(PAGE).toMatch(/href="\/member"/);
  });
});

describe("member profile sign-out", () => {
  it("renders the sign-out button", () => {
    expect(PAGE).toMatch(/from "\.\/sign-out-button"/);
    expect(PAGE).toMatch(/<SignOutButton \/>/);
  });

  it("signs out through the existing logout endpoint and only that endpoint", () => {
    expect(BUTTON).toMatch(/fetch\("\/api\/member-auth\/logout", \{/);
    expect(BUTTON).toMatch(/method: "POST"/);
    expect(BUTTON).not.toMatch(/<form/);
    expect(BUTTON).not.toMatch(/@clerk/);
  });

  it("sends the member to the sign-in page after a successful sign-out", () => {
    expect(BUTTON).toMatch(/router\.push\("\/member\/sign-in"\)/);
  });

  it("does not call the logout endpoint from the page itself", () => {
    expect(PAGE).not.toMatch(/\/api\/member-auth\/logout/);
  });
});
