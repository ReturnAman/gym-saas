import Link from "next/link";

import {
  ATTENDANCE_SOURCE_LABELS,
  formatKolkataDate,
  formatKolkataTime,
} from "@/lib/attendance";
import { MEMBERSHIP_STATUS_LABELS } from "@/lib/members";
import { listMembers } from "@/lib/server/members";
import { requireEntitledOrganizationContext } from "@/lib/server/subscriptions";
import {
  MAX_TODAY_SESSIONS,
  getAttendancePermissions,
  listTodayAttendance,
} from "@/lib/server/attendance";

import { CheckOutAllForm, CheckOutForm } from "./check-out-form";
import { CheckInForm } from "./check-in-form";
import styles from "./attendance.module.css";

/**
 * Gym attendance for today (protected).
 *
 * "Today" is the Asia/Kolkata calendar day — the gym's local day — with
 * the bounds converted to UTC inside the service. Authorization is
 * enforced again inside listTodayAttendance; this page only gates the
 * management controls on the caller's role: OWNER/ADMIN/STAFF manage,
 * TRAINER views only.
 *
 * Manual check-in lives here as well as on the member detail page: staff
 * search for a member by name or phone and check them in from the
 * result. The search reuses the tenant-scoped member list, and members
 * with an open session today show as already in the gym instead of a
 * second check-in button (the service would reject the duplicate
 * anyway — this just states it up front).
 */
export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { user, membership } = await requireEntitledOrganizationContext();
  const permissions = getAttendancePermissions(membership.role);
  const today = await listTodayAttendance(user.id);
  const sessions = today.sessions;
  const now = new Date();
  // Exact database counts from the service — never derived from the
  // (possibly bounded) displayed list, so an open session outside the
  // list still counts here and keeps the close-all control visible.
  const openCount = today.openCount;

  const q = ((await searchParams).q ?? "").trim();
  const openMemberIds = new Set(
    sessions.filter((s) => s.checkOutAt === null).map((s) => s.memberId),
  );
  const checkInSearch =
    permissions.canCheckIn && q !== ""
      ? await listMembers(user.id, { search: q, pageSize: 10 })
      : null;

  return (
    <main>
      <div className={styles.pageHeader}>
        <h1>Attendance — today</h1>
        <Link href="/app/org/attendance/qr" className={styles.secondaryButton}>
          Gym QR code
        </Link>
      </div>
      <p className={styles.hint}>
        {formatKolkataDate(now)} · {today.totalCount}{" "}
        {today.totalCount === 1 ? "check-in" : "check-ins"} today
      </p>

      {permissions.canCheckIn && (
        <section aria-label="Check a member in">
          <h2>Check a member in</h2>
          <form className={styles.toolbar} method="get" role="search">
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Search name or phone"
              aria-label="Search members to check in by name or phone"
              className={styles.searchInput}
            />
            <button type="submit" className={styles.secondaryButton}>
              Search
            </button>
            {q !== "" && (
              <Link href="/app/org/attendance" className={styles.secondaryButton}>
                Clear
              </Link>
            )}
          </form>
          {checkInSearch && checkInSearch.total === 0 && (
            <p className={styles.empty}>
              No members match &ldquo;{q}&rdquo;. Try a different name or
              phone number.
            </p>
          )}
          {checkInSearch && checkInSearch.total > 0 && (
            <ul>
              {checkInSearch.items.map((item) => (
                <li key={item.id}>
                  {item.name} · {item.phoneNumber}
                  {item.membershipStatus && (
                    <> · {MEMBERSHIP_STATUS_LABELS[item.membershipStatus]}</>
                  )}{" "}
                  {openMemberIds.has(item.id) ? (
                    <span>Already in the gym</span>
                  ) : (
                    <CheckInForm memberId={item.id} from="gym" />
                  )}
                </li>
              ))}
            </ul>
          )}
          {checkInSearch && checkInSearch.total > checkInSearch.items.length && (
            <p className={styles.hint}>
              Showing {checkInSearch.items.length} of {checkInSearch.total}{" "}
              matches — narrow the search to find the right member.
            </p>
          )}
        </section>
      )}
      {today.truncated && (
        <p className={styles.hint} role="status">
          {`Showing the latest ${MAX_TODAY_SESSIONS} of ${today.totalCount} check-ins. The totals count every check-in today, including the ones not shown.`}
        </p>
      )}

      {sessions.length === 0 ? (
        <p className={styles.empty}>No check-ins yet today.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Check-in</th>
                <th scope="col">Check-out</th>
                <th scope="col">Status</th>
                <th scope="col">Source</th>
                <th scope="col">Recorded by</th>
                {permissions.canManage && <th scope="col">Action</th>}
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>
                    <Link
                      href={`/app/org/members/${session.memberId}`}
                      className={styles.rowLink}
                    >
                      {session.memberName}
                    </Link>
                  </td>
                  <td>{formatKolkataTime(new Date(session.checkInAt))}</td>
                  <td>
                    {session.checkOutAt
                      ? formatKolkataTime(new Date(session.checkOutAt))
                      : "—"}
                  </td>
                  <td>
                    {session.checkOutAt ? (
                      <span
                        className={`${styles.badge} ${styles.badgeCheckedOut}`}
                      >
                        Checked out
                      </span>
                    ) : (
                      <span className={`${styles.badge} ${styles.badgeInGym}`}>
                        In gym
                      </span>
                    )}
                  </td>
                  <td>{ATTENDANCE_SOURCE_LABELS[session.source]}</td>
                  <td>{session.checkedInByRole ?? "—"}</td>
                  {permissions.canManage && (
                    <td>
                      {session.checkOutAt === null && (
                        <CheckOutForm
                          sessionId={session.id}
                          memberId={session.memberId}
                          from="gym"
                        />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {permissions.canManage && openCount > 0 && (
        <div className={styles.endOfDay}>
          <p className={styles.hint}>
            Forgotten check-outs? Close every open session for the day.
          </p>
          <CheckOutAllForm />
        </div>
      )}
    </main>
  );
}
