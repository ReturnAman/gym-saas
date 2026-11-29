import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

const LAYOUT = read("src/app/member/layout.tsx");
const NAV = read("src/app/member/member-nav.tsx");
const ITEMS = read("src/app/member/member-nav-items.ts");

/**
 * Member shell layout coherence (Phase 14C Slice 4, Unit 1): the
 * layout must resolve the member session through the nullable
 * context lookup and must not introduce any new authorization or
 * entitlement gating — the public pages keep their own recovery
 * behaviour and the restricted page keeps its own redirect.
 */
describe("member shell layout scoping", () => {
  it("resolves the session through the nullable context lookup", () => {
    expect(LAYOUT).toMatch(/getMemberContext\(\)/);
    expect(LAYOUT).toMatch(/from "@\/lib\/server\/member-session"/);
    expect(LAYOUT).toMatch(/context !== null/);
  });

  it("introduces no entitlement gating", () => {
    expect(LAYOUT).not.toMatch(/requireEntitledMemberContext/);
    expect(LAYOUT).not.toMatch(/requireMemberContext/);
    expect(LAYOUT).not.toMatch(/redirect\(/);
  });

  it("renders the shell, the gym header, and the nav with the session flag", () => {
    expect(LAYOUT).toMatch(/styles\.shell/);
    expect(LAYOUT).toMatch(/styles\.topBar/);
    expect(LAYOUT).toMatch(/context\.organization\.name/);
    expect(LAYOUT).toMatch(/<MemberNav hasSession=\{context !== null\} \/>/);
  });

  it("hides the nav without a session and on the public pages", () => {
    expect(NAV).toMatch(/usePathname/);
    expect(NAV).toMatch(/!hasSession/);
    expect(NAV).toMatch(/isMemberNavHidden\(pathname\)/);
    expect(ITEMS).toMatch(/"\/member\/sign-in"/);
    expect(ITEMS).toMatch(/"\/member\/scan"/);
    expect(ITEMS).toMatch(/"\/member\/restricted"/);
  });

  it("keeps Check-in active on the scan route", () => {
    expect(ITEMS).toMatch(/"\/member\/scan"/);
    expect(ITEMS).toMatch(/isMemberNavItemActive/);
  });
});
