/**
 * Organization dashboard — Slice 3 restyle.
 *
 * Hermetic: the context, subscription view, and report summary are
 * mocked; the REAL offer-prompt and claim-verification helpers run.
 * The page renders to string.
 *
 * Pins: the summary values render as metric cards (same numbers,
 * same sources); the role line and the old seven-link list are
 * gone; TRAINER sees no outstanding money and no pending-claims
 * line, while OWNER sees both; the needs-attention section vanishes
 * entirely when nothing needs attention for the caller.
 */
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReportSummary } from "@/lib/server/reports";

const { mockRequireContext, mockGetView, mockGetSummary } = vi.hoisted(
  () => ({
    mockRequireContext: vi.fn(),
    mockGetView: vi.fn(),
    mockGetSummary: vi.fn(),
  }),
);

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/server/subscriptions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/subscriptions")>();
  return {
    ...actual,
    requireEntitledOrganizationContext: mockRequireContext,
    getOwnerSubscriptionView: mockGetView,
  };
});

vi.mock("@/lib/server/reports", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/reports")>();
  return { ...actual, getReportSummary: mockGetSummary };
});

vi.mock("@/lib/server/payment-claims", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/payment-claims")>();
  return actual;
});

vi.mock("../subscription/actions", () => ({
  dismissOfferPromptAction: vi.fn(),
  requestOfferAction: vi.fn(),
}));

import OrganizationPage from "./page";

const SUMMARY: ReportSummary = {
  range: {
    from: "2026-11-01",
    to: "2026-11-27",
    fromStart: new Date(Date.UTC(2026, 10, 29)),
    toEndExclusive: new Date(Date.UTC(2026, 10, 28)),
  },
  moneyVisible: true,
  members: { total: 12, active: 10, expiring: 2, expired: 1, noMembership: 0 },
  today: { checkIns: 5, openSessions: 2 },
  attendanceInRange: { checkIns: 40, uniqueMembers: 11 },
  revenue: null,
  outstanding: { totalPaise: 250_000, membersWithOutstanding: 3 },
  pendingClaims: 2,
  expiringSoon: [],
  topOutstanding: [],
  dailyRevenue: [],
  dailyAttendance: [],
};

function setContext(role: string) {
  mockRequireContext.mockResolvedValue({
    user: { id: "staff-1" },
    membership: { role },
    organization: { id: "org-secret", name: "Sunrise Fitness" },
  });
}

function setView(state = "TRIAL_ACTIVE") {
  mockGetView.mockResolvedValue({
    subscription: {
      trialEndsAt: new Date(Date.UTC(2026, 11, 4, 0, 0, 0)),
      paidThroughAt: null,
    },
    state,
    offers: [],
    latestPayment: null,
  });
}

function normalize(html: string): string {
  // React inserts <!-- --> markers between JSX expressions; strip
  // them so split sentences read contiguously, then collapse space.
  return html.replace(/<!-- -->/g, "").replace(/\s+/g, " ");
}

async function renderDashboard(role = "OWNER"): Promise<string> {
  setContext(role);
  return normalize(renderToString(await OrganizationPage()));
}

beforeEach(() => {
  vi.clearAllMocks();
  setView();
  mockGetSummary.mockResolvedValue(SUMMARY);
});

describe("organization dashboard — Slice 3", () => {
  it("renders the summary as metric cards with the same values", async () => {
    const html = await renderDashboard("OWNER");
    expect(html).toContain("Sunrise Fitness");
    expect(html).toContain("Today at a glance");
    expect(html).toContain("Members");
    expect(html).toContain("12");
    expect(html).toContain("Expiring within 7 days");
    expect(html).toContain("Check-ins today");
    expect(html).toContain("5");
    expect(html).toContain("2 in the gym now");
    expect(html).toContain("Outstanding");
    expect(html).toContain("₹2,500");
    expect(html).toContain("from 3 members");
  });

  it("keeps the trial panel and the needs-attention links for OWNER", async () => {
    const html = await renderDashboard("OWNER");
    expect(html).toContain("Free trial");
    expect(html).toContain("4 Dec 2026");
    expect(html).toContain("View subscription");
    expect(html).toContain("Needs attention");
    expect(html).toContain("2 memberships expiring soon");
    expect(html).toContain("2 payment claims awaiting verification");
  });

  it("removes the role line and the old seven-link list", async () => {
    const html = await renderDashboard("OWNER");
    expect(html).not.toContain("Your role:");
    expect(html).not.toContain('href="/app/org/reports"');
    expect(html).not.toContain('href="/app/org/attendance"');
    expect(html).not.toContain('href="/app/org/join-requests"');
    expect(html).not.toContain('href="/app/org/staff"');
    expect(html).not.toContain('href="/app/org/settings"');
  });

  it("hides outstanding money and the pending-claims line from TRAINER", async () => {
    mockGetSummary.mockResolvedValue({
      ...SUMMARY,
      moneyVisible: false,
      outstanding: null,
    });
    const html = await renderDashboard("TRAINER");
    expect(html).not.toContain("Outstanding");
    expect(html).not.toContain("₹2,500");
    expect(html).not.toContain("payment claims awaiting verification");
    expect(html).not.toContain("2 payment claims");
    // The expiring-memberships line stays visible to TRAINER.
    expect(html).toContain("Needs attention");
    expect(html).toContain("2 memberships expiring soon");
  });

  it("hides the whole needs-attention section when nothing needs the caller's attention", async () => {
    mockGetSummary.mockResolvedValue({
      ...SUMMARY,
      members: { ...SUMMARY.members, expiring: 0 },
      moneyVisible: false,
      outstanding: null,
    });
    const html = await renderDashboard("TRAINER");
    expect(html).not.toContain("Needs attention");
  });

  it("shows the empty state when the gym has no members yet", async () => {
    mockGetSummary.mockResolvedValue({
      ...SUMMARY,
      members: { total: 0, active: 0, expiring: 0, expired: 0, noMembership: 0 },
    });
    const html = await renderDashboard("OWNER");
    expect(html).toContain("No members yet");
    expect(html).toContain("Add your first member");
    expect(html).toContain('href="/app/org/members/new"');
  });
});
