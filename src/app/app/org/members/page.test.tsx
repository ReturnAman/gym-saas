/**
 * Members list — TRAINER financial visibility.
 *
 * Hermetic: the context and list services are mocked, the REAL
 * money-visibility helper runs, and the page renders to string.
 * Pins: TRAINER sees no Outstanding column (table or mobile cards),
 * no outstanding amounts, and no payment status — no Payment
 * column, no payment badges, no payment filter, and a payment
 * value in the URL is ignored — while OWNER, ADMIN, and STAFF see
 * all of them; member names, phones, statuses, and plans stay
 * visible to TRAINER.
 */
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MemberListResult } from "@/lib/server/members";

const { mockRequireContext, mockListMembers } = vi.hoisted(() => ({
  mockRequireContext: vi.fn(),
  mockListMembers: vi.fn(),
}));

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

vi.mock("@/lib/server/subscriptions", () => ({
  requireEntitledOrganizationContext: mockRequireContext,
}));

vi.mock("@/lib/server/members", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/members")>();
  return { ...actual, listMembers: mockListMembers };
});

vi.mock("./add-members-choice", () => ({
  AddMembersChoice: () => null,
}));

import MembersPage from "./page";

const LIST: MemberListResult = {
  items: [
    {
      id: "member-1",
      name: "Asha Rao",
      phoneNumber: "9000000021",
      plan: "MONTHLY",
      planLabel: "Monthly",
      startDate: "2026-01-01",
      expiryDate: "2026-02-01",
      membershipStatus: "ACTIVE",
      paymentStatus: "PARTIALLY_PAID",
      feePaise: 100_000,
      paidPaise: 50_000,
      outstandingPaise: 50_000,
    },
    {
      id: "member-2",
      name: "Rahul Sharma",
      phoneNumber: "9876543210",
      plan: "SIX_MONTHS",
      planLabel: "6 Months",
      startDate: "2026-01-01",
      expiryDate: "2026-07-01",
      membershipStatus: "ACTIVE",
      paymentStatus: "PAID",
      feePaise: 600_000,
      paidPaise: 600_000,
      outstandingPaise: 0,
    },
  ],
  total: 2,
  page: 1,
  pageSize: 20,
  totalPages: 1,
};

function setContext(role: string) {
  mockRequireContext.mockResolvedValue({
    user: { id: "staff-1" },
    membership: { role },
    organization: { id: "org-secret", name: "Sunrise Fitness" },
  });
}

function normalize(html: string): string {
  return html.replace(/\s+/g, " ");
}

async function renderList(
  role = "OWNER",
  params: Record<string, string> = {},
): Promise<string> {
  setContext(role);
  return normalize(
    renderToString(
      await MembersPage({ searchParams: Promise.resolve(params) }),
    ),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockListMembers.mockResolvedValue(LIST);
});

describe("members list — TRAINER financial visibility", () => {
  it("shows the Outstanding column, Payment column, and payment filter to OWNER", async () => {
    const html = await renderList("OWNER");
    expect(html).toContain("Outstanding");
    expect(html).toContain("Payment");
    expect(html).toContain("Partially paid");
    expect(html).toContain("Paid");
    expect(html).toContain("Filter by payment status");
    expect(html).toContain("All payments");
    expect(html).toContain("₹500");
    expect(html).toContain("Asha Rao");
    expect(mockListMembers).toHaveBeenCalledWith("staff-1", {
      search: undefined,
      membershipStatus: undefined,
      paymentStatus: undefined,
      page: 1,
    });
  });

  it("shows the Outstanding column and payment status to ADMIN", async () => {
    const html = await renderList("ADMIN");
    expect(html).toContain("Outstanding");
    expect(html).toContain("Payment");
    expect(html).toContain("Partially paid");
    expect(html).toContain("Paid");
    expect(html).toContain("₹500");
  });

  it("shows the Outstanding column and payment status to STAFF", async () => {
    const html = await renderList("STAFF");
    expect(html).toContain("Outstanding");
    expect(html).toContain("Payment");
    expect(html).toContain("Partially paid");
    expect(html).toContain("Paid");
    expect(html).toContain("₹500");
  });

  it("passes a payment filter through for OWNER", async () => {
    await renderList("OWNER", { payment: "UNPAID" });
    expect(mockListMembers).toHaveBeenCalledWith("staff-1", {
      search: undefined,
      membershipStatus: undefined,
      paymentStatus: "UNPAID",
      page: 1,
    });
  });

  it("hides the Outstanding column, Payment column, and every amount and payment status from TRAINER", async () => {
    const html = await renderList("TRAINER");
    expect(html).not.toContain("Outstanding");
    expect(html).not.toContain("₹500");
    expect(html).not.toContain("₹0");
    // No payment status anywhere: no Payment column, no badges in
    // the table or the mobile cards, no filter and no filter label.
    expect(html).not.toContain("Payment");
    expect(html).not.toContain("Partially paid");
    expect(html).not.toContain("Paid");
    expect(html).not.toContain("All payments");
    expect(html).not.toContain("Filter by payment status");
    // Non-financial member information stays.
    expect(html).toContain("Asha Rao");
    expect(html).toContain("Rahul Sharma");
    expect(html).toContain("9000000021");
    expect(html).toContain("Monthly");
    expect(html).toContain("Active");
  });

  it("ignores a payment value in the URL for TRAINER", async () => {
    const html = await renderList("TRAINER", { payment: "UNPAID" });
    expect(mockListMembers).toHaveBeenCalledWith("staff-1", {
      search: undefined,
      membershipStatus: undefined,
      paymentStatus: undefined,
      page: 1,
    });
    // Both members render — the list was not partitioned by payment.
    expect(html).toContain("Asha Rao");
    expect(html).toContain("Rahul Sharma");
    expect(html).not.toContain("Payment");
  });
});
