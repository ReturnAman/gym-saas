import Link from "next/link";

import {
  MEMBERSHIP_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  formatInr,
} from "@/lib/members";
import { requireEntitledOrganizationContext } from "@/lib/server/subscriptions";
import {
  ReportValidationError,
  getReportSummary,
  type ReportSummary,
} from "@/lib/server/reports";

import styles from "./reports.module.css";

/**
 * Owner reports (Workstream E).
 *
 * All figures come from getReportSummary: real ledger records inside the
 * caller's own gym, date-range filtered, money derived from the central
 * net funnel (confirmed payments minus reversals). A payment claim
 * never enters any total. TRAINER sees member/attendance figures only —
 * the money sections render only when summary.moneyVisible is true.
 * Dates are UTC calendar days, the same convention as membership dates.
 * Daily tables show the most recent 31 days of the range; the CSV
 * exports always cover the full selected range.
 */

const DAILY_DISPLAY_LIMIT = 31;

interface ReportsSearchParams {
  from?: string;
  to?: string;
}

function exportHref(
  type: string,
  summary: ReportSummary,
  withRange: boolean,
): string {
  const query = new URLSearchParams({ type });
  if (withRange) {
    query.set("from", summary.range.from);
    query.set("to", summary.range.to);
  }
  return `/app/org/reports/export?${query.toString()}`;
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<ReportsSearchParams>;
}) {
  const { user } = await requireEntitledOrganizationContext();
  const params = await searchParams;

  let summary: ReportSummary | null = null;
  let rangeError: string | null = null;
  try {
    summary = await getReportSummary(user.id, params.from, params.to);
  } catch (error) {
    if (error instanceof ReportValidationError) {
      rangeError = error.message;
      summary = await getReportSummary(user.id);
    } else {
      throw error;
    }
  }

  const dailyRevenue = summary.dailyRevenue.slice(-DAILY_DISPLAY_LIMIT);
  const dailyAttendance = summary.dailyAttendance.slice(-DAILY_DISPLAY_LIMIT);
  const showingDailyNote =
    summary.dailyRevenue.length > DAILY_DISPLAY_LIMIT
      ? `Showing the most recent ${DAILY_DISPLAY_LIMIT} days. The CSV exports cover the full range.`
      : null;

  return (
    <main>
      <div className={styles.pageHeader}>
        <h1>Reports</h1>
        <Link href="/app/org" className={styles.secondaryButton}>
          Back to dashboard
        </Link>
      </div>

      <form className={styles.toolbar} method="get">
        <label className={styles.field}>
          From
          <input
            type="date"
            name="from"
            defaultValue={summary.range.from}
            className={styles.input}
          />
        </label>
        <label className={styles.field}>
          To
          <input
            type="date"
            name="to"
            defaultValue={summary.range.to}
            className={styles.input}
          />
        </label>
        <button type="submit" className={styles.button}>
          Show report
        </button>
        {(params.from || params.to) && (
          <Link href="/app/org/reports" className={styles.secondaryButton}>
            Last 30 days
          </Link>
        )}
      </form>

      {rangeError && (
        <p role="alert" className={styles.hint}>
          {rangeError} Showing the last 30 days instead.
        </p>
      )}

      <p className={styles.hint}>
        {summary.range.from} to {summary.range.to} · UTC calendar days.
        Outstanding is fee minus confirmed payments (net of reversals);
        payment claims awaiting verification never count as paid.
      </p>

      {summary.members.total === 0 ? (
        <section className={styles.stateBox} aria-label="No members yet">
          <h2>No members yet</h2>
          <p>
            Reports need members first. Add your first member and the
            figures here will fill in from real records.
          </p>
          <div className={styles.stateActions}>
            <Link href="/app/org/members/new" className={styles.button}>
              Add member
            </Link>
          </div>
        </section>
      ) : (
        <>
          <div className={styles.statGrid} aria-label="Gym summary">
            <div className={styles.statCard}>
              <p className={styles.statValue}>{summary.members.total}</p>
              <p className={styles.statLabel}>Total members</p>
            </div>
            <div className={styles.statCard}>
              <p className={styles.statValue}>{summary.members.active}</p>
              <p className={styles.statLabel}>Active memberships</p>
            </div>
            <div className={styles.statCard}>
              <p className={styles.statValue}>{summary.members.expiring}</p>
              <p className={styles.statLabel}>Expiring within 7 days</p>
            </div>
            <div className={styles.statCard}>
              <p className={styles.statValue}>{summary.members.expired}</p>
              <p className={styles.statLabel}>Expired memberships</p>
            </div>
            <div className={styles.statCard}>
              <p className={styles.statValue}>{summary.today.checkIns}</p>
              <p className={styles.statLabel}>Check-ins today</p>
            </div>
            <div className={styles.statCard}>
              <p className={styles.statValue}>{summary.today.openSessions}</p>
              <p className={styles.statLabel}>In the gym now</p>
            </div>
            <div className={styles.statCard}>
              <p className={styles.statValue}>{summary.pendingClaims}</p>
              <p className={styles.statLabel}>Payment claims awaiting verification</p>
            </div>
            {summary.moneyVisible && summary.revenue && (
              <div className={styles.statCard}>
                <p className={styles.statValue}>
                  {formatInr(summary.revenue.netPaise)}
                </p>
                <p className={styles.statLabel}>
                  Net collected in range ({summary.revenue.paymentCount}{" "}
                  payments
                  {summary.revenue.reversalCount > 0
                    ? `, ${summary.revenue.reversalCount} reversals`
                    : ""}
                  )
                </p>
              </div>
            )}
            {summary.moneyVisible && summary.outstanding && (
              <div className={styles.statCard}>
                <p className={styles.statValue}>
                  {formatInr(summary.outstanding.totalPaise)}
                </p>
                <p className={styles.statLabel}>
                  Outstanding from {summary.outstanding.membersWithOutstanding}{" "}
                  member
                  {summary.outstanding.membersWithOutstanding === 1 ? "" : "s"}
                </p>
              </div>
            )}
          </div>

          <section className={styles.section} aria-label="Expiring soon">
            <h2>Memberships expiring soon</h2>
            {summary.expiringSoon.length === 0 ? (
              <p className={styles.hint}>
                No memberships expire in the next 7 days.
              </p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col">Plan</th>
                      <th scope="col">Expires</th>
                      <th scope="col">Status</th>
                      {summary.moneyVisible && <th scope="col">Outstanding</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {summary.expiringSoon.map((row) => (
                      <tr key={row.memberId}>
                        <td>
                          <Link
                            href={`/app/org/members/${row.memberId}`}
                            className={styles.rowLink}
                          >
                            {row.name}
                          </Link>
                        </td>
                        <td>{row.planLabel ?? "—"}</td>
                        <td>{row.expiryDate.split("-").reverse().join("/")}</td>
                        <td>
                          {MEMBERSHIP_STATUS_LABELS[row.membershipStatus]}
                        </td>
                        {summary.moneyVisible && (
                          <td>{formatInr(row.outstandingPaise)}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {summary.moneyVisible && (
            <section className={styles.section} aria-label="Largest outstanding balances">
              <h2>Largest outstanding balances</h2>
              {summary.topOutstanding.length === 0 ? (
                <p className={styles.hint}>No outstanding balances.</p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        <th scope="col">Plan</th>
                        <th scope="col">Expires</th>
                        <th scope="col">Payment</th>
                        <th scope="col">Paid</th>
                        <th scope="col">Outstanding</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.topOutstanding.map((row) => (
                        <tr key={row.memberId}>
                          <td>
                            <Link
                              href={`/app/org/members/${row.memberId}`}
                              className={styles.rowLink}
                            >
                              {row.name}
                            </Link>
                          </td>
                          <td>{row.planLabel ?? "—"}</td>
                          <td>
                            {row.expiryDate
                              ? row.expiryDate.split("-").reverse().join("/")
                              : "—"}
                          </td>
                          <td>{PAYMENT_STATUS_LABELS[row.paymentStatus]}</td>
                          <td>{formatInr(row.paidPaise)}</td>
                          <td>{formatInr(row.outstandingPaise)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          <section className={styles.section} aria-label="Attendance by day">
            <h2>Attendance by day</h2>
            {showingDailyNote && <p className={styles.hint}>{showingDailyNote}</p>}
            {summary.attendanceInRange.checkIns === 0 ? (
              <p className={styles.hint}>No check-ins in this range.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Check-ins</th>
                      <th scope="col">Members</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyAttendance
                      .filter((row) => row.checkIns > 0)
                      .map((row) => (
                        <tr key={row.date}>
                          <td>{row.date.split("-").reverse().join("/")}</td>
                          <td>{row.checkIns}</td>
                          <td>{row.uniqueMembers}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {summary.moneyVisible && summary.revenue && (
            <section className={styles.section} aria-label="Revenue by day">
              <h2>Revenue by day</h2>
              {showingDailyNote && <p className={styles.hint}>{showingDailyNote}</p>}
              {summary.revenue.paymentCount === 0 &&
              summary.revenue.reversalCount === 0 ? (
                <p className={styles.hint}>
                  No confirmed payments or reversals in this range.
                </p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Collected</th>
                        <th scope="col">Reversed</th>
                        <th scope="col">Net</th>
                        <th scope="col">Payments</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dailyRevenue
                        .filter(
                          (row) =>
                            row.paymentCount > 0 || row.reversedPaise > 0,
                        )
                        .map((row) => (
                          <tr key={row.date}>
                            <td>{row.date.split("-").reverse().join("/")}</td>
                            <td>{formatInr(row.collectedPaise)}</td>
                            <td>{formatInr(row.reversedPaise)}</td>
                            <td>{formatInr(row.netPaise)}</td>
                            <td>{row.paymentCount}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      <section className={styles.section} aria-label="Exports">
        <h2>Exports</h2>
        <p className={styles.hint}>
          CSV downloads contain only this gym&apos;s data. Payment exports
          cover the selected date range; the members export is the full
          current list.
        </p>
        <div className={styles.stateActions}>
          <a href={exportHref("members", summary, false)} className={styles.secondaryButton}>
            Members CSV
          </a>
          <a href={exportHref("attendance", summary, true)} className={styles.secondaryButton}>
            Attendance CSV
          </a>
          {summary.moneyVisible && (
            <a href={exportHref("payments", summary, true)} className={styles.secondaryButton}>
              Payments CSV
            </a>
          )}
        </div>
      </section>
    </main>
  );
}
