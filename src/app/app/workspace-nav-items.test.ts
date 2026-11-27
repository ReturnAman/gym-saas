/**
 * Workspace navigation visibility — role → items, using the REAL
 * authorization helpers (the rules themselves are not mocked).
 *
 * Pins: OWNER and ADMIN see all eight items; STAFF loses Staff;
 * TRAINER loses Payment claims, Pending members, and Staff;
 * Subscription is never an item; the QR page is not a separate
 * item; only the dashboard is exact-matched.
 */
import type { Role } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/db", () => ({
  db: {
    organizationMembership: { findFirst: vi.fn() },
    member: { findMany: vi.fn() },
    payment: { findMany: vi.fn(), groupBy: vi.fn() },
    paymentReversal: { findMany: vi.fn(), groupBy: vi.fn() },
    paymentClaim: { count: vi.fn() },
    attendanceSession: { count: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { getWorkspaceNavItems } from "./workspace-nav-items";

function labels(role: Role): string[] {
  return getWorkspaceNavItems(role).map((item) => item.label);
}

function hrefs(role: Role): string[] {
  return getWorkspaceNavItems(role).map((item) => item.href);
}

describe("workspace navigation visibility", () => {
  it("shows all eight items to OWNER and ADMIN", () => {
    const expected = [
      "Dashboard",
      "Members",
      "Attendance",
      "Payment claims",
      "Reports",
      "Pending members",
      "Staff",
      "Settings",
    ];
    expect(labels("OWNER" as Role)).toEqual(expected);
    expect(labels("ADMIN" as Role)).toEqual(expected);
  });

  it("hides Staff from STAFF", () => {
    expect(labels("STAFF" as Role)).toEqual([
      "Dashboard",
      "Members",
      "Attendance",
      "Payment claims",
      "Reports",
      "Pending members",
      "Settings",
    ]);
  });

  it("hides Payment claims, Pending members, and Staff from TRAINER", () => {
    expect(labels("TRAINER" as Role)).toEqual([
      "Dashboard",
      "Members",
      "Attendance",
      "Reports",
      "Settings",
    ]);
  });

  it("never includes Subscription or a QR item", () => {
    for (const role of ["OWNER", "ADMIN", "STAFF", "TRAINER"] as Role[]) {
      expect(hrefs(role)).not.toContain("/app/subscription");
      expect(hrefs(role)).not.toContain("/app/org/attendance/qr");
    }
  });

  it("marks only the dashboard exact (sub-pages keep their parent active)", () => {
    const items = getWorkspaceNavItems("OWNER" as Role);
    expect(items.find((item) => item.href === "/app/org")?.exact).toBe(true);
    expect(items.filter((item) => item.exact)).toHaveLength(1);
  });
});
