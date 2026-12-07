import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

const PAGE = read("src/app/member/more/page.tsx");

/**
 * Member more page coherence (Phase 14C Slice 4, Unit 3): the page
 * is only a short list of the secondary member destinations —
 * Payments and Profile — behind the same entitlement gate the other
 * member pages use. Announcements are deferred and have no link
 * here, and the profile destination itself lands in Unit 4.
 */
describe("member more page scoping", () => {
  it("requires the entitled member session context", () => {
    expect(PAGE).toMatch(/requireEntitledMemberContext/);
    expect(PAGE).toMatch(/from "@\/lib\/server\/subscriptions"/);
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

describe("member more page content", () => {
  it("links Payments and Profile, and back to home", () => {
    expect(PAGE).toMatch(/href="\/member\/payments"/);
    expect(PAGE).toMatch(/href="\/member\/profile"/);
    expect(PAGE).toMatch(/href="\/member"/);
  });

  it("links only the secondary destinations, not the main tabs", () => {
    expect(PAGE).not.toMatch(/href="\/member\/attendance"/);
    expect(PAGE).not.toMatch(/href="\/member\/check-in"/);
    expect(PAGE).not.toMatch(/href="\/member\/membership"/);
    expect(PAGE).not.toMatch(/href="\/member\/scan"/);
  });

  it("has no announcements link, placeholder, or fake feature", () => {
    // The page comment names the deferred destination; the page
    // itself must not link to it or render it as a feature.
    expect(PAGE).not.toMatch(/href="\/member\/announcements"/);
    expect(PAGE).not.toMatch(/>Announcements</);
  });

  it("carries no placeholder or engagement content", () => {
    expect(PAGE).not.toMatch(/streak/i);
    expect(PAGE).not.toMatch(/challenge/i);
    expect(PAGE).not.toMatch(/percentage/i);
    expect(PAGE).not.toMatch(/occupancy/i);
  });
});
