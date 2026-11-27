import "server-only";

import { Prisma, type Role } from "@prisma/client";

import {
  PLAN_LABELS,
  deriveMembershipPayments,
  deriveMembershipStatus,
  derivePaymentStatus,
  parseDateInput,
  startOfUtcDay,
  type MembershipStatus,
  type PaymentStatus,
} from "../members";
import { getPrimaryMembership } from "./authorization";
import { db } from "./db";
import { sumConfirmedPaymentsByMembership } from "./payments";
import { getKolkataDayBoundsUtc } from "../attendance";

/**
 * Server-side Reports service (Workstream E).
 *
 * Every figure derives from real ledger records inside the caller's own
 * organization — never from a persisted balance, never from placeholder
 * data, and never from another gym. Money follows the one central
 * funnel: paid is the NET confirmed total (payments minus reversals)
 * from sumConfirmedPaymentsByMembership, and outstanding is fee − paid
 * floored at ₹0, exactly as the member list and member detail derive
 * them. A payment claim never enters any total here.
 *
 * Date ranges are UTC calendar days (the same convention as membership
 * dates): `from` is inclusive, `to` is inclusive, and the range is
 * capped at 366 days. Daily buckets are keyed by the UTC date of the
 * underlying instant.
 *
 * Roles (05-AUTHORIZATION.md §8): OWNER, ADMIN and STAFF see money;
 * TRAINER sees member/attendance figures only (the role is barred from
 * financial operations) and is denied the payments export.
 */

/** Thrown when the caller lacks permission or the tenant scope fails. */
export class ReportAuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReportAuthorizationError";
  }
}

/** Thrown when a requested date range is malformed. */
export class ReportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReportValidationError";
  }
}

/** Roles allowed to see money figures and the payments export. */
export function canViewMoneyReports(role: Role): boolean {
  return role === "OWNER" || role === "ADMIN" || role === "STAFF";
}

/** Roles allowed to view reports at all (staff roles + TRAINER). */
export function canViewReports(role: Role): boolean {
  return canViewMoneyReports(role) || role === "TRAINER";
}

interface ReportScope {
  userId: string;
  organizationId: string;
  role: Role;
}

async function resolveScope(userId: string): Promise<ReportScope> {
  if (!userId) {
    throw new ReportAuthorizationError("Authentication is required.");
  }
  const membership = await getPrimaryMembership(userId);
  if (!membership) {
    throw new ReportAuthorizationError("You do not belong to an organization.");
  }
  return {
    userId,
    organizationId: membership.organizationId,
    role: membership.role,
  };
}

/** A validated, inclusive UTC-calendar-day range. */
export interface ReportRange {
  from: string;
  to: string;
  /** Inclusive start instant (00:00 UTC on `from`). */
  fromStart: Date;
  /** Exclusive end instant (00:00 UTC the day after `to`). */
  toEndExclusive: Date;
}

export const MAX_REPORT_RANGE_DAYS = 366;
export const DEFAULT_REPORT_RANGE_DAYS = 30;

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** UTC-midnight Date → "YYYY-MM-DD". */
export function toDateString(date: Date): string {
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

/**
 * Validate a caller-supplied date range. Defaults to the last
 * DEFAULT_REPORT_RANGE_DAYS days ending today (UTC). Rejects malformed
 * dates, a reversed range, and ranges longer than MAX_REPORT_RANGE_DAYS.
 */
export function parseReportRange(
  fromInput?: string,
  toInput?: string,
  now: Date = new Date(),
): ReportRange {
  const fromText = (fromInput ?? "").trim() || null;
  const toText = (toInput ?? "").trim() || null;
  if ((fromText && !DATE_REGEX.test(fromText)) || (toText && !DATE_REGEX.test(toText))) {
    throw new ReportValidationError("Dates must be in YYYY-MM-DD format.");
  }
  const fromDate = fromText ? parseDateInput(fromText) : null;
  const toDate = toText ? parseDateInput(toText) : null;
  if ((fromText && !fromDate) || (toText && !toDate)) {
    throw new ReportValidationError("Dates must be real calendar dates.");
  }
  const from = fromDate ?? startOfUtcDay(new Date(now.getTime() - (DEFAULT_REPORT_RANGE_DAYS - 1) * 86_400_000));
  const to = toDate ?? startOfUtcDay(now);
  if (from.getTime() > to.getTime()) {
    throw new ReportValidationError("The start date must not be after the end date.");
  }
  const spanDays = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  if (spanDays > MAX_REPORT_RANGE_DAYS) {
    throw new ReportValidationError(
      `The report range must be at most ${MAX_REPORT_RANGE_DAYS} days.`,
    );
  }
  return {
    from: toDateString(from),
    to: toDateString(to),
    fromStart: from,
    toEndExclusive: new Date(to.getTime() + 86_400_000),
  };
}

/** Prisma.Decimal → integer paise (exact; Decimal mul is not floating point). */
function decimalToPaise(value: Prisma.Decimal): number {
  return value.mul(100).toNumber();
}

/** Integer paise → "1234.56" rupees for CSV output. */
export function paiseToRupees(paise: number): string {
  return (paise / 100).toFixed(2);
}

export interface ExpiringMemberRow {
  memberId: string;
  name: string;
  phoneNumber: string;
  planLabel: string | null;
  expiryDate: string;
  membershipStatus: MembershipStatus;
  outstandingPaise: number;
}

export interface OutstandingMemberRow {
  memberId: string;
  name: string;
  phoneNumber: string;
  planLabel: string | null;
  expiryDate: string | null;
  membershipStatus: MembershipStatus | null;
  feePaise: number;
  paidPaise: number;
  outstandingPaise: number;
  paymentStatus: PaymentStatus;
}

export interface DailyRevenueRow {
  date: string;
  collectedPaise: number;
  reversedPaise: number;
  netPaise: number;
  paymentCount: number;
}

export interface DailyAttendanceRow {
  date: string;
  checkIns: number;
  uniqueMembers: number;
}

export interface ReportSummary {
  range: ReportRange;
  /** True when the caller may see the money fields below. */
  moneyVisible: boolean;
  members: {
    total: number;
    active: number;
    expiring: number;
    expired: number;
    noMembership: number;
  };
  today: { checkIns: number; openSessions: number };
  attendanceInRange: { checkIns: number; uniqueMembers: number };
  revenue: {
    collectedPaise: number;
    reversedPaise: number;
    netPaise: number;
    paymentCount: number;
    reversalCount: number;
  } | null;
  outstanding: { totalPaise: number; membersWithOutstanding: number } | null;
  pendingClaims: number;
  expiringSoon: ExpiringMemberRow[];
  topOutstanding: OutstandingMemberRow[];
  dailyRevenue: DailyRevenueRow[];
  dailyAttendance: DailyAttendanceRow[];
}

/** Expiring-soon / top-outstanding lists are display-bounded; totals never derive from them. */
export const REPORT_LIST_LIMIT = 10;

function listDatesInRange(range: ReportRange): string[] {
  const dates: string[] = [];
  for (
    let day = range.fromStart.getTime();
    day < range.toEndExclusive.getTime();
    day += 86_400_000
  ) {
    dates.push(toDateString(new Date(day)));
  }
  return dates;
}

/**
 * The org report: member/membership counts, today's attendance, the
 * date-range revenue and attendance series, outstanding totals, the
 * pending-claim count, and the two bounded action lists (expiring soon,
 * largest outstanding). All reads are pinned to the caller's own
 * organization; money fields are null for TRAINER.
 */
export async function getReportSummary(
  userId: string,
  fromInput?: string,
  toInput?: string,
  now: Date = new Date(),
): Promise<ReportSummary> {
  const scope = await resolveScope(userId);
  if (!canViewReports(scope.role)) {
    throw new ReportAuthorizationError(
      "You do not have permission to view reports.",
    );
  }
  const range = parseReportRange(fromInput, toInput, now);
  const moneyVisible = canViewMoneyReports(scope.role);

  const members = await db.member.findMany({
    where: { organizationId: scope.organizationId },
    orderBy: { createdAt: "desc" },
    include: {
      memberships: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  const latestIds = members.flatMap((m) =>
    m.memberships[0] ? [m.memberships[0].id] : [],
  );
  const sums = await sumConfirmedPaymentsByMembership(
    scope.organizationId,
    latestIds,
  );

  const counts = { total: members.length, active: 0, expiring: 0, expired: 0, noMembership: 0 };
  const expiringSoon: ExpiringMemberRow[] = [];
  const outstandingRows: OutstandingMemberRow[] = [];
  let outstandingTotalPaise = 0;
  let membersWithOutstanding = 0;
  for (const member of members) {
    const latest = member.memberships[0];
    if (!latest) {
      counts.noMembership += 1;
      continue;
    }
    const status = deriveMembershipStatus(latest.expiryDate, now);
    if (status === "ACTIVE") counts.active += 1;
    else if (status === "EXPIRING") counts.expiring += 1;
    else counts.expired += 1;
    const feePaise = decimalToPaise(latest.fee);
    const { paidPaise, outstandingPaise } = deriveMembershipPayments(
      feePaise,
      sums.get(latest.id) ?? 0,
    );
    if (status === "EXPIRING") {
      expiringSoon.push({
        memberId: member.id,
        name: member.name,
        phoneNumber: member.phoneNumber,
        planLabel: PLAN_LABELS[latest.plan],
        expiryDate: toDateString(latest.expiryDate),
        membershipStatus: status,
        outstandingPaise,
      });
    }
    if (outstandingPaise > 0) {
      outstandingTotalPaise += outstandingPaise;
      membersWithOutstanding += 1;
      outstandingRows.push({
        memberId: member.id,
        name: member.name,
        phoneNumber: member.phoneNumber,
        planLabel: PLAN_LABELS[latest.plan],
        expiryDate: toDateString(latest.expiryDate),
        membershipStatus: status,
        feePaise,
        paidPaise,
        outstandingPaise,
        paymentStatus: derivePaymentStatus(feePaise, paidPaise),
      });
    }
  }
  expiringSoon.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  outstandingRows.sort((a, b) => b.outstandingPaise - a.outstandingPaise);

  const kolkataToday = getKolkataDayBoundsUtc(now);
  const [todayCheckIns, openSessions, pendingClaims] = await Promise.all([
    db.attendanceSession.count({
      where: {
        organizationId: scope.organizationId,
        checkInAt: { gte: kolkataToday.startUtc, lt: kolkataToday.endUtc },
      },
    }),
    db.attendanceSession.count({
      where: { organizationId: scope.organizationId, checkOutAt: null },
    }),
    db.paymentClaim.count({
      where: { organizationId: scope.organizationId, status: "PENDING" },
    }),
  ]);

  const [payments, reversals, sessions] = await Promise.all([
    db.payment.findMany({
      where: {
        organizationId: scope.organizationId,
        confirmedAt: { gte: range.fromStart, lt: range.toEndExclusive },
      },
      orderBy: { confirmedAt: "asc" },
      select: { amount: true, confirmedAt: true },
    }),
    db.paymentReversal.findMany({
      where: {
        organizationId: scope.organizationId,
        createdAt: { gte: range.fromStart, lt: range.toEndExclusive },
      },
      select: { amount: true, createdAt: true },
    }),
    db.attendanceSession.findMany({
      where: {
        organizationId: scope.organizationId,
        checkInAt: { gte: range.fromStart, lt: range.toEndExclusive },
      },
      orderBy: { checkInAt: "asc" },
      select: { memberId: true, checkInAt: true },
    }),
  ]);

  const dates = listDatesInRange(range);
  const revenueByDate = new Map<string, DailyRevenueRow>();
  const attendanceByDate = new Map<string, { checkIns: number; members: Set<string> }>();
  for (const date of dates) {
    revenueByDate.set(date, { date, collectedPaise: 0, reversedPaise: 0, netPaise: 0, paymentCount: 0 });
    attendanceByDate.set(date, { checkIns: 0, members: new Set() });
  }
  let collectedPaise = 0;
  for (const payment of payments) {
    const paise = decimalToPaise(payment.amount);
    collectedPaise += paise;
    const row = revenueByDate.get(toDateString(payment.confirmedAt));
    if (row) {
      row.collectedPaise += paise;
      row.paymentCount += 1;
    }
  }
  let reversedPaise = 0;
  for (const reversal of reversals) {
    const paise = decimalToPaise(reversal.amount);
    reversedPaise += paise;
    const row = revenueByDate.get(toDateString(reversal.createdAt));
    if (row) row.reversedPaise += paise;
  }
  const dailyRevenue = [...revenueByDate.values()].map((row) => ({
    ...row,
    netPaise: row.collectedPaise - row.reversedPaise,
  }));
  const uniqueMembersInRange = new Set<string>();
  for (const session of sessions) {
    uniqueMembersInRange.add(session.memberId);
    const day = attendanceByDate.get(toDateString(session.checkInAt));
    if (day) {
      day.checkIns += 1;
      day.members.add(session.memberId);
    }
  }
  const dailyAttendance = [...attendanceByDate.entries()].map(([date, day]) => ({
    date,
    checkIns: day.checkIns,
    uniqueMembers: day.members.size,
  }));

  return {
    range,
    moneyVisible,
    members: counts,
    today: { checkIns: todayCheckIns, openSessions },
    attendanceInRange: {
      checkIns: sessions.length,
      uniqueMembers: uniqueMembersInRange.size,
    },
    revenue: moneyVisible
      ? {
          collectedPaise,
          reversedPaise,
          netPaise: collectedPaise - reversedPaise,
          paymentCount: payments.length,
          reversalCount: reversals.length,
        }
      : null,
    outstanding: moneyVisible
      ? { totalPaise: outstandingTotalPaise, membersWithOutstanding }
      : null,
    pendingClaims,
    expiringSoon: expiringSoon.slice(0, REPORT_LIST_LIMIT),
    topOutstanding: moneyVisible
      ? outstandingRows.slice(0, REPORT_LIST_LIMIT)
      : [],
    dailyRevenue,
    dailyAttendance,
  };
}

// ---------------------------------------------------------------------------
// CSV exports
// ---------------------------------------------------------------------------

/** RFC 4180 field escaping: quote when the value needs it, double quotes. */
export function escapeCsvCell(value: string | null | undefined): string {
  const text = value ?? "";
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function buildCsv(headers: string[], rows: (string | null | undefined)[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}

export interface ExportResult {
  filename: string;
  csv: string;
}

function exportFilename(kind: string, range: ReportRange): string {
  return `${kind}-${range.from}_to_${range.to}.csv`;
}

/**
 * Members export: one row per member with their latest membership and
 * derived money figures. TRAINER may export this (they may already view
 * the member list); money columns are included — the member list shows
 * the same figures to TRAINER.
 */
export async function exportMembersCsv(userId: string): Promise<ExportResult> {
  const scope = await resolveScope(userId);
  if (!canViewReports(scope.role)) {
    throw new ReportAuthorizationError(
      "You do not have permission to export members.",
    );
  }
  // TRAINER may export the non-financial member list, but the money
  // columns and the payment-status column are omitted server-side —
  // the values never reach the download. The payments export stays
  // denied to TRAINER entirely (exportPaymentsCsv).
  const moneyVisible = canViewMoneyReports(scope.role);
  const moneyHeaders = moneyVisible
    ? ["Fee (INR)", "Paid (INR)", "Outstanding (INR)"]
    : [];
  const members = await db.member.findMany({
    where: { organizationId: scope.organizationId },
    orderBy: { createdAt: "desc" },
    include: {
      memberships: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  const sums = await sumConfirmedPaymentsByMembership(
    scope.organizationId,
    members.flatMap((m) => (m.memberships[0] ? [m.memberships[0].id] : [])),
  );
  const rows = members.map((member) => {
    const latest = member.memberships[0];
    if (!latest) {
      return [
        member.name,
        member.phoneNumber,
        "",
        "",
        "",
        "",
        ...(moneyVisible ? [""] : []),
        ...moneyHeaders.map(() => ""),
      ];
    }
    const feePaise = decimalToPaise(latest.fee);
    const { paidPaise, outstandingPaise } = deriveMembershipPayments(
      feePaise,
      sums.get(latest.id) ?? 0,
    );
    return [
      member.name,
      member.phoneNumber,
      PLAN_LABELS[latest.plan],
      toDateString(latest.startDate),
      toDateString(latest.expiryDate),
      deriveMembershipStatus(latest.expiryDate),
      ...(moneyVisible ? [derivePaymentStatus(feePaise, paidPaise)] : []),
      ...(moneyVisible
        ? [
            paiseToRupees(feePaise),
            paiseToRupees(paidPaise),
            paiseToRupees(outstandingPaise),
          ]
        : []),
    ];
  });
  const today = toDateString(new Date());
  return {
    filename: `members-${today}.csv`,
    csv: buildCsv(
      ["Name", "Phone", "Plan", "Start date", "Expiry date", "Membership status", ...(moneyVisible ? ["Payment status"] : []), ...moneyHeaders],
      rows,
    ),
  };
}

/**
 * Payments export: one row per confirmed payment in the range, with the
 * total reversed against it and the net amount. OWNER/ADMIN/STAFF only.
 */
export async function exportPaymentsCsv(
  userId: string,
  fromInput?: string,
  toInput?: string,
  now: Date = new Date(),
): Promise<ExportResult> {
  const scope = await resolveScope(userId);
  if (!canViewMoneyReports(scope.role)) {
    throw new ReportAuthorizationError(
      "You do not have permission to export payments.",
    );
  }
  const range = parseReportRange(fromInput, toInput, now);
  const payments = await db.payment.findMany({
    where: {
      organizationId: scope.organizationId,
      confirmedAt: { gte: range.fromStart, lt: range.toEndExclusive },
    },
    orderBy: { confirmedAt: "asc" },
    include: { member: { select: { name: true } } },
  });
  const reversalRows = await db.paymentReversal.groupBy({
    by: ["paymentId"],
    where: { organizationId: scope.organizationId },
    _sum: { amount: true },
  });
  const reversedByPaymentId = new Map(
    reversalRows.map((row) => [
      row.paymentId,
      row._sum.amount ? decimalToPaise(row._sum.amount) : 0,
    ]),
  );
  const rows = payments.map((payment) => {
    const amountPaise = decimalToPaise(payment.amount);
    const reversedPaise = reversedByPaymentId.get(payment.id) ?? 0;
    return [
      payment.confirmedAt.toISOString(),
      payment.member.name,
      payment.paymentMethod,
      payment.reference ?? "",
      paiseToRupees(amountPaise),
      paiseToRupees(reversedPaise),
      paiseToRupees(amountPaise - reversedPaise),
    ];
  });
  return {
    filename: exportFilename("payments", range),
    csv: buildCsv(
      ["Confirmed at", "Member", "Method", "Reference", "Amount (INR)", "Reversed (INR)", "Net (INR)"],
      rows,
    ),
  };
}

/**
 * Attendance export: one row per check-in in the range. TRAINER may
 * export this (they may already view attendance).
 */
export async function exportAttendanceCsv(
  userId: string,
  fromInput?: string,
  toInput?: string,
  now: Date = new Date(),
): Promise<ExportResult> {
  const scope = await resolveScope(userId);
  if (!canViewReports(scope.role)) {
    throw new ReportAuthorizationError(
      "You do not have permission to export attendance.",
    );
  }
  const range = parseReportRange(fromInput, toInput, now);
  const sessions = await db.attendanceSession.findMany({
    where: {
      organizationId: scope.organizationId,
      checkInAt: { gte: range.fromStart, lt: range.toEndExclusive },
    },
    orderBy: { checkInAt: "asc" },
    include: { member: { select: { name: true } } },
  });
  const rows = sessions.map((session) => [
    session.member.name,
    session.checkInAt.toISOString(),
    session.checkOutAt ? session.checkOutAt.toISOString() : "",
    session.source,
    session.checkOutAt ? "No" : "Yes",
  ]);
  return {
    filename: exportFilename("attendance", range),
    csv: buildCsv(
      ["Member", "Check-in", "Check-out", "Source", "Still in gym"],
      rows,
    ),
  };
}
