import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

const SHELL = read("src/app/member/member-shell.module.css");
const HOME = read("src/app/member/page.tsx");
const MEMBERSHIP = read("src/app/member/membership/page.tsx");
const PAYMENTS = read("src/app/member/payments/page.tsx");
const CHECK_IN_BUTTON = read("src/app/member/check-in/check-in-button.tsx");
const SIGN_OUT_BUTTON = read("src/app/member/profile/sign-out-button.tsx");
const CLAIM_FORM = read("src/app/member/payments/claim-form.tsx");

/**
 * Member polish coherence (Phase 14C Slice 4, Unit 5): the member
 * shell carries one shared content layer — typography, spacing,
 * cards, links, buttons, inputs, and the lime focus treatment —
 * built only from the approved design tokens, with a single primary
 * action, a single secondary action, and one attention notice. The
 * pages apply those classes; they do not invent their own button or
 * card styles.
 */
describe("member shell content layer", () => {
  it("styles the shared content elements inside the shell", () => {
    expect(SHELL).toMatch(/\.shell main h1 \{/);
    expect(SHELL).toMatch(/\.shell main h2 \{/);
    expect(SHELL).toMatch(/\.shell main p \{/);
    expect(SHELL).toMatch(/\.shell main a \{/);
    expect(SHELL).toMatch(/\.shell main dl \{/);
    expect(SHELL).toMatch(/\.shell main ul \{/);
    expect(SHELL).toMatch(/\.shell main li \{/);
    expect(SHELL).toMatch(/\.shell main button \{/);
    expect(SHELL).toMatch(/\.shell main :is\(input, select, textarea\) \{/);
    expect(SHELL).toMatch(/\.shell main label \{/);
  });

  it("uses only the approved design tokens, no new palette", () => {
    expect(SHELL).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(SHELL).toMatch(/var\(--lime\)/);
    expect(SHELL).toMatch(/var\(--canvas\)/);
    expect(SHELL).toMatch(/var\(--surface\)/);
    expect(SHELL).toMatch(/var\(--line\)/);
    expect(SHELL).toMatch(/var\(--ink\)/);
    expect(SHELL).toMatch(/var\(--amber\)/);
    expect(SHELL).toMatch(/var\(--amber-soft\)/);
  });

  it("keeps the lime focus treatment", () => {
    expect(SHELL).toMatch(/:focus-visible/);
    expect(SHELL).toMatch(/outline: 2px solid var\(--lime\)/);
  });

  it("keeps the 42rem content column and the tab-bar clearance", () => {
    expect(SHELL).toMatch(/max-width: 42rem/);
    expect(SHELL).toMatch(/padding-bottom: 6rem/);
    expect(SHELL).toMatch(/env\(safe-area-inset-bottom/);
  });
});

describe("member primary and secondary actions", () => {
  it("defines one primary action: lime fill with dark text", () => {
    expect(SHELL).toMatch(/\.shell main :is\(a, button\)\.primaryAction \{/);
    expect(SHELL).toMatch(/background: var\(--lime\)/);
    expect(SHELL).toMatch(/color: var\(--canvas\)/);
    expect(SHELL).toMatch(/min-height: 44px/);
  });

  it("sizes the primary-action link the same as a primary button", () => {
    // The shared size rule covers both, so a link styled as an
    // action is the same 44px pill as a button styled as one.
    expect(SHELL).toMatch(/\.shell main :is\(button, a\.primaryAction\) \{/);
    expect(SHELL).toMatch(/border-radius: 999px/);
  });

  it("defines one secondary action: charcoal surface with a fine border", () => {
    expect(SHELL).toMatch(/\.shell main button\.secondaryAction \{/);
    expect(SHELL).toMatch(/background: var\(--surface\)/);
    expect(SHELL).toMatch(/border: 1px solid var\(--line\)/);
  });

  it("styles the Home Check-in link as the primary action", () => {
    expect(HOME).toMatch(/className=\{shellStyles\.primaryAction\}/);
    expect(HOME).toMatch(/href="\/member\/check-in"/);
  });

  it("styles the check-in button and the claim submit as primary actions", () => {
    expect(CHECK_IN_BUTTON).toMatch(/className=\{shellStyles\.primaryAction\}/);
    expect(CLAIM_FORM).toMatch(/className=\{shellStyles\.primaryAction\}/);
  });

  it("styles sign-out as the secondary action", () => {
    expect(SIGN_OUT_BUTTON).toMatch(
      /className=\{shellStyles\.secondaryAction\}/,
    );
  });
});

describe("member expired notice", () => {
  it("defines one attention notice for the expired message", () => {
    expect(SHELL).toMatch(/\.shell main p\.notice \{/);
    expect(SHELL).toMatch(/background: var\(--amber-soft\)/);
    expect(SHELL).toMatch(/border: 1px solid var\(--amber\)/);
  });

  it("applies the notice to the expired message on Home and Membership", () => {
    expect(HOME).toMatch(
      /<p className=\{shellStyles\.notice\}>Please see the front desk\.<\/p>/,
    );
    expect(MEMBERSHIP).toMatch(
      /<p className=\{shellStyles\.notice\}>Please see the front desk\.<\/p>/,
    );
  });

  it("applies the notice to the expired message on Payments without changing its copy", () => {
    expect(PAYMENTS).toMatch(/<p className=\{shellStyles\.notice\}>/);
    expect(PAYMENTS).toMatch(
      /This membership has expired\. Please see the front desk to/,
    );
  });
});

describe("member navigation labels at 390px", () => {
  it("shrinks the tab labels under 44rem without renaming any tab", () => {
    expect(SHELL).toMatch(/@media \(max-width: 44rem\)/);
    expect(SHELL).toMatch(/font-size: 0\.75rem/);
    expect(SHELL).toMatch(/letter-spacing: -0\.01em/);
  });
});
