import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  shouldShowOfferPrompt,
  type SubscriptionWindow,
} from "../subscriptions";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const PAGE = readFileSync(
  path.join(repoRoot, "src/app/app/subscription/page.tsx"),
  "utf8",
);

const DAY_MS = 24 * 60 * 60_000;

function liveTrial(now: Date, remainingMs: number) {
  const subscription: SubscriptionWindow & {
    offerPromptDismissedAt?: Date | null;
  } = {
    suspendedAt: null,
    paidThroughAt: null,
    trialEndsAt: new Date(now.getTime() + remainingMs),
  };
  return subscription;
}

/**
 * Offer-prompt visibility on the subscription (recovery) screen.
 *
 * The prompt lives on two surfaces — the org home and /app/subscription
 * — and dismissal is sticky: once the owner dismisses it, it must stay
 * hidden on both. The org home already checked dismissal; the
 * subscription page did not, so a dismissed prompt reappeared there.
 * shouldShowOfferPrompt is the single rule both surfaces must satisfy.
 */
describe("shouldShowOfferPrompt", () => {
  it("shows the prompt while the trial is live inside its final 48 hours", () => {
    const now = new Date();
    expect(
      shouldShowOfferPrompt(liveTrial(now, 24 * 60 * 60_000), [], true, now),
    ).toBe(true);
  });

  it("shows the prompt at exactly 48 hours remaining (window boundary)", () => {
    const now = new Date();
    expect(
      shouldShowOfferPrompt(liveTrial(now, 48 * 60 * 60_000), [], true, now),
    ).toBe(true);
  });

  it("hides the prompt once the owner dismisses it, even inside the window", () => {
    const now = new Date();
    const subscription = liveTrial(now, 24 * 60 * 60_000);
    subscription.offerPromptDismissedAt = new Date(now.getTime() - 60_000);
    expect(shouldShowOfferPrompt(subscription, [], true, now)).toBe(false);
  });

  it("hides the prompt when an offer is pending or approved", () => {
    const now = new Date();
    const subscription = liveTrial(now, 24 * 60 * 60_000);
    expect(
      shouldShowOfferPrompt(
        subscription,
        [{ status: "REQUESTED" }],
        true,
        now,
      ),
    ).toBe(false);
    expect(
      shouldShowOfferPrompt(
        subscription,
        [{ status: "APPROVED" }],
        true,
        now,
      ),
    ).toBe(false);
  });

  it("does not treat an accepted offer as suppressing the prompt", () => {
    const now = new Date();
    expect(
      shouldShowOfferPrompt(
        liveTrial(now, 24 * 60 * 60_000),
        [{ status: "ACCEPTED" }],
        true,
        now,
      ),
    ).toBe(true);
  });

  it("hides the prompt outside the final 48 hours", () => {
    const now = new Date();
    expect(
      shouldShowOfferPrompt(liveTrial(now, 3 * DAY_MS), [], true, now),
    ).toBe(false);
  });

  it("hides the prompt for an expired trial and for a suspended gym", () => {
    const now = new Date();
    expect(
      shouldShowOfferPrompt(liveTrial(now, -60_000), [], true, now),
    ).toBe(false);
    const suspended = liveTrial(now, 24 * 60 * 60_000);
    suspended.suspendedAt = new Date(now.getTime() - 60_000);
    expect(shouldShowOfferPrompt(suspended, [], true, now)).toBe(false);
  });

  it("hides the prompt for non-owners and for gyms with no subscription", () => {
    const now = new Date();
    expect(
      shouldShowOfferPrompt(
        liveTrial(now, 24 * 60 * 60_000),
        [],
        false,
        now,
      ),
    ).toBe(false);
    expect(shouldShowOfferPrompt(null, [], true, now)).toBe(false);
  });
});

describe("subscription page prompt wiring", () => {
  it("renders the prompt through shouldShowOfferPrompt (dismissal-aware)", () => {
    expect(PAGE).toMatch(/shouldShowOfferPrompt\(subscription, offers, isOwner, now\)/);
  });

  it("does not gate the prompt on the raw window alone", () => {
    expect(PAGE).not.toMatch(
      /!pendingOffer && !approvedOffer && inOfferWindow && isOwner &&/,
    );
  });
});
