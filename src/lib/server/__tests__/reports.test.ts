import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  mockOrgMembershipFindFirst,
  mockMemberFindMany,
  mockPaymentFindMany,
  mockPaymentGroupBy,
  mockPaymentReversalFindMany,
  mockPaymentReversalGroupBy,
  mockPaymentClaimCount,
  mockAttendanceCount,
  mockAttendanceFindMany,
} = vi.hoisted(() => ({
  mockOrgMembershipFindFirst: vi.fn(),
  mockMemberFindMany: vi.fn(),
  mockPaymentFindMany: vi.fn(),
  mockPaymentGroupBy: vi.fn(),
  mockPaymentReversalFindMany: vi.fn(),
  mockPaymentReversalGroupBy: vi.fn(),
  mockPaymentClaimCount: vi.fn(),
  mockAttendanceCount: vi.fn(),
  mockAttendanceFindMany: vi.fn(),
}));

vi.mock("@/lib/server/db", () => ({
  db: {
    organizationMembership: { findFirst: mockOrgMembershipFindFirst },
    member: { findMany: mockMemberFindMany },
    payment: { findMany: mockPaymentFindMany, groupBy: mockPaymentGroupBy },
    paymentReversal: {
      findMany: mockPaymentReversalFindMany,
      groupBy: mockPaymentReversalGroupBy,
    },
    paymentClaim: { count: mockPaymentClaimCount },
    attendanceSession: {
      count: mockAttendanceCount,
      findMany: mockAttendanceFindMany,
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/server/auth", () => ({
  getCurrentUser: vi.fn(),
}));

import {
  ReportAuthorizationError,
  ReportValidationError,
  escapeCsvCell,
  exportAttendanceCsv,
  exportMembersCsv,
  exportPaymentsCsv,
  getReportSummary,
  paiseToRupees,
  parseReportRange,
} from "@/lib/server/reports";

const USER_ID = "b2198c2a-f96e-22da-cd1a-00222444be2e";
const ORG_ID = "c3298d3b-a07f-33eb-de2b-00333455cf3f";
// Fixed "now" so membership statuses are deterministic: 2026-11-27 UTC.
const NOW = new Date(Date.UTC(2026, 10, 27, 12, 0, 0));

function mockRoleScope(role: string) {
  mockOrgMembershipFindFirst.mockResolvedValue({
    userId: USER_ID,
    organizationId: ORG_ID,
    role,
  });
}

function memberRow(overrides: {
  id: string;
  name?: string;
  expiry?: Date | null;
  fee?: string;
  membershipId?: string;
}) {
  const membership = overrides.expiry
    ? [
        {
          id: overrides.membershipId ?? `membership-${overrides.id}`,
          plan: "SIX_MONTHS",
          startDate: new Date(Date.UTC(2026, 7, 1)),
          expiryDate: overrides.expiry,
          fee: new Prisma.Decimal(overrides.fee ?? "6000"),
        },
      ]
    : [];
  return {
    id: overrides.id,
    name: overrides.name ?? "Rahul Sharma",
    phoneNumber: "9876543210",
    memberships: membership,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRoleScope("OWNER");
  mockMemberFindMany.mockResolvedValue([]);
  mockPaymentGroupBy.mockResolvedValue([]);
  mockPaymentReversalGroupBy.mockResolvedValue([]);
  mockPaymentFindMany.mockResolvedValue([]);
  mockPaymentReversalFindMany.mockResolvedValue([]);
  mockAttendanceFindMany.mockResolvedValue([]);
  mockAttendanceCount.mockResolvedValue(0);
  mockPaymentClaimCount.mockResolvedValue(0);
});

describe("parseReportRange", () => {
  it("defaults to the last 30 days ending today", () => {
    const range = parseReportRange(undefined, undefined, NOW);
    expect(range.from).toBe("2026-10-29");
    expect(range.to).toBe("2026-11-27");
    expect(range.fromStart.toISOString()).toBe("2026-10-29T00:00:00.000Z");
    expect(range.toEndExclusive.toISOString()).toBe("2026-11-28T00:00:00.000Z");
  });

  it("accepts an explicit range", () => {
    const range = parseReportRange("2026-11-01", "2026-11-07", NOW);
    expect(range.from).toBe("2026-11-01");
    expect(range.to).toBe("2026-11-07");
  });

  it("rejects malformed dates", () => {
    expect(() => parseReportRange("27/11/2026", undefined, NOW)).toThrow(
      ReportValidationError,
    );
    expect(() => parseReportRange("2026-13-01", undefined, NOW)).toThrow(
      ReportValidationError,
    );
  });

  it("rejects a reversed range and ranges over 366 days", () => {
    expect(() => parseReportRange("2026-11-07", "2026-11-01", NOW)).toThrow(
      ReportValidationError,
    );
    expect(() => parseReportRange("2025-01-01", "2026-11-27", NOW)).toThrow(
      ReportValidationError,
    );
  });
});

describe("CSV helpers", () => {
  it("quotes fields containing commas, quotes, or newlines", () => {
    expect(escapeCsvCell("plain")).toBe("plain");
    expect(escapeCsvCell("Sharma, Rahul")).toBe('"Sharma, Rahul"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvCell(null)).toBe("");
  });

  it("formats paise as exact rupees", () => {
    expect(paiseToRupees(600_000)).toBe("6000.00");
    expect(paiseToRupees(250_050)).toBe("2500.50");
    expect(paiseToRupees(0)).toBe("0.00");
  });
});

describe("getReportSummary", () => {
  function mockMembers() {
    mockMemberFindMany.mockResolvedValue([
      memberRow({ id: "m-active", expiry: new Date(Date.UTC(2027, 0, 1)) }),
      memberRow({
        id: "m-expiring",
        name: "Priya Nair",
        expiry: new Date(Date.UTC(2026, 11, 1)),
      }),
      memberRow({
        id: "m-expired",
        name: "Amit Kumar",
        expiry: new Date(Date.UTC(2026, 10, 1)),
        membershipId: "membership-m-expired",
      }),
      memberRow({ id: "m-none", name: "No Membership", expiry: null }),
    ]);
    // Only the expired member has paid anything: ₹2,500 of ₹6,000.
    mockPaymentGroupBy.mockResolvedValue([
      {
        membershipId: "membership-m-expired",
        _sum: { amount: new Prisma.Decimal("2500") },
      },
    ]);
  }

  it("derives member counts from the latest membership and outstanding from the net funnel", async () => {
    mockMembers();
    const summary = await getReportSummary(USER_ID, "2026-11-01", "2026-11-27", NOW);
    expect(summary.members).toEqual({
      total: 4,
      active: 1,
      expiring: 1,
      expired: 1,
      noMembership: 1,
    });
    // Expired member: fee ₹6,000 − paid ₹2,500 = ₹3,500 outstanding.
    // Active + expiring members paid ₹0 → ₹6,000 each outstanding.
    expect(summary.outstanding).toEqual({
      totalPaise: 1_550_000,
      membersWithOutstanding: 3,
    });
    expect(summary.topOutstanding[0]?.memberId).toBe("m-active");
    expect(summary.topOutstanding).toHaveLength(3);
    expect(summary.expiringSoon).toHaveLength(1);
    expect(summary.expiringSoon[0]?.memberId).toBe("m-expiring");
  });

  it("sums range revenue net of reversals and zero-fills daily buckets", async () => {
    mockMembers();
    mockPaymentFindMany.mockResolvedValue([
      { amount: new Prisma.Decimal("2000"), confirmedAt: new Date(Date.UTC(2026, 10, 10, 5, 0, 0)) },
      { amount: new Prisma.Decimal("500"), confirmedAt: new Date(Date.UTC(2026, 10, 10, 6, 0, 0)) },
    ]);
    mockPaymentReversalFindMany.mockResolvedValue([
      { amount: new Prisma.Decimal("200"), createdAt: new Date(Date.UTC(2026, 10, 11, 5, 0, 0)) },
    ]);
    mockAttendanceFindMany.mockResolvedValue([
      { memberId: "m-active", checkInAt: new Date(Date.UTC(2026, 10, 10, 5, 0, 0)) },
      { memberId: "m-active", checkInAt: new Date(Date.UTC(2026, 10, 12, 5, 0, 0)) },
      { memberId: "m-expired", checkInAt: new Date(Date.UTC(2026, 10, 12, 6, 0, 0)) },
    ]);

    const summary = await getReportSummary(USER_ID, "2026-11-10", "2026-11-12", NOW);
    expect(summary.revenue).toEqual({
      collectedPaise: 250_000,
      reversedPaise: 20_000,
      netPaise: 230_000,
      paymentCount: 2,
      reversalCount: 1,
    });
    expect(summary.attendanceInRange).toEqual({ checkIns: 3, uniqueMembers: 2 });
    // Three days in range → three buckets, including the zero day.
    expect(summary.dailyRevenue).toHaveLength(3);
    expect(summary.dailyRevenue[0]).toMatchObject({
      date: "2026-11-10",
      collectedPaise: 250_000,
      paymentCount: 2,
    });
    expect(summary.dailyRevenue[1]).toMatchObject({
      date: "2026-11-11",
      collectedPaise: 0,
      reversedPaise: 20_000,
      netPaise: -20_000,
    });
    expect(summary.dailyAttendance[2]).toEqual({
      date: "2026-11-12",
      checkIns: 2,
      uniqueMembers: 2,
    });
  });

  it("scopes every query to the caller's organization", async () => {
    mockMembers();
    await getReportSummary(USER_ID, "2026-11-01", "2026-11-27", NOW);
    expect(mockMemberFindMany.mock.calls[0]?.[0].where.organizationId).toBe(ORG_ID);
    expect(mockPaymentFindMany.mock.calls[0]?.[0].where.organizationId).toBe(ORG_ID);
    expect(mockAttendanceFindMany.mock.calls[0]?.[0].where.organizationId).toBe(ORG_ID);
    expect(mockPaymentClaimCount.mock.calls[0]?.[0].where.organizationId).toBe(ORG_ID);
  });

  it("hides money from TRAINER but still shows member and attendance counts", async () => {
    mockRoleScope("TRAINER");
    mockMembers();
    const summary = await getReportSummary(USER_ID, "2026-11-01", "2026-11-27", NOW);
    expect(summary.moneyVisible).toBe(false);
    expect(summary.revenue).toBeNull();
    expect(summary.outstanding).toBeNull();
    expect(summary.topOutstanding).toEqual([]);
    expect(summary.members.total).toBe(4);
  });

  it("rejects callers with no organization membership", async () => {
    mockOrgMembershipFindFirst.mockResolvedValue(null);
    await expect(
      getReportSummary(USER_ID, "2026-11-01", "2026-11-27", NOW),
    ).rejects.toThrow(ReportAuthorizationError);
  });
});

describe("exports", () => {
  it("exports members with derived money and CSV-escapes names", async () => {
    mockMemberFindMany.mockResolvedValue([
      memberRow({
        id: "m-1",
        name: "Sharma, Rahul",
        expiry: new Date(Date.UTC(2027, 0, 1)),
        membershipId: "membership-m-1",
      }),
    ]);
    mockPaymentGroupBy.mockResolvedValue([
      { membershipId: "membership-m-1", _sum: { amount: new Prisma.Decimal("2500") } },
    ]);
    const result = await exportMembersCsv(USER_ID);
    expect(result.filename).toMatch(/^members-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = result.csv.split("\r\n");
    expect(lines[0]).toBe(
      "Name,Phone,Plan,Start date,Expiry date,Membership status,Payment status,Fee (INR),Paid (INR),Outstanding (INR)",
    );
    expect(lines[1]).toContain('"Sharma, Rahul"');
    expect(lines[1]).toContain("2500.00");
    expect(lines[1]).toContain("3500.00");
  });

  it("exports members without money columns and without payment status for TRAINER", async () => {
    mockRoleScope("TRAINER");
    mockMemberFindMany.mockResolvedValue([
      memberRow({
        id: "m-1",
        name: "Sharma, Rahul",
        expiry: new Date(Date.UTC(2027, 0, 1)),
        membershipId: "membership-m-1",
      }),
    ]);
    mockPaymentGroupBy.mockResolvedValue([
      { membershipId: "membership-m-1", _sum: { amount: new Prisma.Decimal("2500") } },
    ]);
    const result = await exportMembersCsv(USER_ID);
    expect(result.filename).toMatch(/^members-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = result.csv.split("\r\n");
    expect(lines[0]).toBe(
      "Name,Phone,Plan,Start date,Expiry date,Membership status",
    );
    expect(lines[1]).toContain('"Sharma, Rahul"');
    expect(lines[1]).not.toContain("2500.00");
    expect(lines[1]).not.toContain("3500.00");
    expect(lines[1]).not.toContain("6000.00");
    expect(result.csv).not.toContain("Fee (INR)");
    expect(result.csv).not.toContain("Paid (INR)");
    expect(result.csv).not.toContain("Outstanding (INR)");
    // No payment-status label or value anywhere in the file.
    expect(result.csv).not.toContain("Payment status");
    expect(result.csv).not.toContain("PARTIALLY_PAID");
    expect(result.csv).not.toContain("PAID");
  });

  it("exports members with payment status and money columns for ADMIN and STAFF", async () => {
    for (const role of ["ADMIN", "STAFF"] as const) {
      mockRoleScope(role);
      mockMemberFindMany.mockResolvedValue([
        memberRow({
          id: "m-1",
          name: "Sharma, Rahul",
          expiry: new Date(Date.UTC(2027, 0, 1)),
          membershipId: "membership-m-1",
        }),
      ]);
      mockPaymentGroupBy.mockResolvedValue([
        { membershipId: "membership-m-1", _sum: { amount: new Prisma.Decimal("2500") } },
      ]);
      const result = await exportMembersCsv(USER_ID);
      const lines = result.csv.split("\r\n");
      expect(lines[0]).toBe(
        "Name,Phone,Plan,Start date,Expiry date,Membership status,Payment status,Fee (INR),Paid (INR),Outstanding (INR)",
      );
      expect(lines[1]).toContain("PARTIALLY_PAID");
      expect(lines[1]).toContain("2500.00");
      expect(lines[1]).toContain("3500.00");
    }
  });

  it("denies the payments export to TRAINER", async () => {
    mockRoleScope("TRAINER");
    await expect(exportPaymentsCsv(USER_ID, "2026-11-01", "2026-11-27", NOW)).rejects.toThrow(
      ReportAuthorizationError,
    );
  });

  it("exports payments net of reversals and attendance with open sessions", async () => {
    mockPaymentFindMany.mockResolvedValue([
      {
        id: "p-1",
        amount: new Prisma.Decimal("2000"),
        paymentMethod: "UPI",
        reference: "UTR1",
        confirmedAt: new Date(Date.UTC(2026, 10, 10, 5, 0, 0)),
        member: { name: "Rahul Sharma" },
      },
    ]);
    mockPaymentReversalGroupBy.mockResolvedValue([
      { paymentId: "p-1", _sum: { amount: new Prisma.Decimal("200") } },
    ]);
    const payments = await exportPaymentsCsv(USER_ID, "2026-11-01", "2026-11-27", NOW);
    expect(payments.filename).toBe("payments-2026-11-01_to_2026-11-27.csv");
    expect(payments.csv).toContain("2000.00,200.00,1800.00");

    mockAttendanceFindMany.mockResolvedValue([
      {
        memberId: "m-1",
        checkInAt: new Date(Date.UTC(2026, 10, 10, 5, 0, 0)),
        checkOutAt: null,
        source: "QR",
        member: { name: "Rahul Sharma" },
      },
    ]);
    const attendance = await exportAttendanceCsv(USER_ID, "2026-11-01", "2026-11-27", NOW);
    expect(attendance.csv).toContain("Rahul Sharma");
    expect(attendance.csv).toContain("Yes");
  });
});
