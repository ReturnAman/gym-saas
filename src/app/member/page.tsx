import Link from "next/link";

import { redirect } from "next/navigation";

import {
  attendanceSourceLabel,
  formatKolkataDate,
  formatKolkataDateTime,
  formatKolkataTime,
} from "@/lib/attendance";
import {
  MEMBERSHIP_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  PLAN_LABELS,
  formatDate,
  startOfUtcDay,
} from "@/lib/members";
import { getOwnAttendancePage } from "@/lib/server/attendance";
import { getMemberContext } from "@/lib/server/member-session";
import {
  getOwnMembershipSummary,
  memberClaimScope,
} from "@/lib/server/payment-claims";
import {
  getOrganizationSubscription,
  isOperationsState,
  resolveEffectiveState,
} from "@/lib/server/subscriptions";

import shellStyles from "./member-shell.module.css";

const MS_PER_DAY = 86_400_000;
/** How many completed visits the home shows, besides the open session. */
const RECENT_VISITS_COUNT = 5;

/**
 * Days left on a membership, counted the same way the membership
 * status is derived (deriveMembershipStatus): whole UTC days from
 * today to the expiry day. Never negative — an expired membership
 * has 0 days left and the expired notice carries the state.
 */
function daysRemaining(expiryDate: Date, today: Date = new Date()): number {
  const diffDays = Math.round(
    (startOfUtcDay(expiryDate).getTime() - startOfUtcDay(today).getTime()) /
      MS_PER_DAY,
  );
  return Math.max(0, diffDays);
}

function formatDaysRemaining(days: number): string {
  return days === 1 ? "1 day" : `${days} days`;
}

/**
 * Member home (Phase 14C Slice 4, Unit 2).
 *
 * Everything here is scoped by the verified member session: the
 * context resolver is the only input, the membership summary reads
 * through the claim scope translated from that context, and the
 * attendance read takes the context directly — no value from the
 * request can steer them to another gym or another member. The
 * signed-out branch stays ungated so authentication remains
 * possible, and a restricted gym still redirects to the restricted
 * notice. Identity and session details live on the profile page
 * (Unit 4), not here.
 */
export default async function MemberPage() {
  const context = await getMemberContext();

  if (!context || !context.member) {
    return (
      <main>
        <h1>Member sign-in</h1>
        <p>No active member session.</p>
        <p>Scan your gym&apos;s QR code to sign in and check in.</p>
        <p>
          <Link href="/member/scan">Scan gym QR</Link>
        </p>
      </main>
    );
  }

  const { organization, member } = context;
  // Entitlement gate for the member landing itself: members of a
  // restricted gym see the restricted notice, not gym operations.
  const subscription = await getOrganizationSubscription(organization.id);
  if (
    !isOperationsState(resolveEffectiveState(subscription, new Date()))
  ) {
    redirect("/member/restricted");
  }

  const scope = memberClaimScope(context);
  const [summary, { openSession, history }] = await Promise.all([
    getOwnMembershipSummary(scope),
    getOwnAttendancePage(context, 30),
  ]);
  const sessions = history ?? [];
  // The open session already has its own message above; keep it out
  // of the recent-visits list so it is not shown twice. Up to five
  // other visits remain.
  const recentVisits = sessions
    .filter((session) => session.id !== openSession?.id)
    .slice(0, RECENT_VISITS_COUNT);

  return (
    <main>
      <h1>Hi, {member.name}</h1>
      <p>
        <Link href="/member/check-in" className={shellStyles.primaryAction}>
          Check in
        </Link>
      </p>

      <h2>Your membership</h2>
      {summary === null ? (
        <p>
          You don&apos;t have a membership at this gym yet. Please see the
          front desk.
        </p>
      ) : (
        <>
          <dl>
            <dt>Plan</dt>
            <dd>{PLAN_LABELS[summary.plan]}</dd>
            <dt>Membership status</dt>
            <dd>{MEMBERSHIP_STATUS_LABELS[summary.membershipStatus]}</dd>
            <dt>Valid until</dt>
            <dd>{formatDate(new Date(summary.expiryDate))}</dd>
            <dt>Days remaining</dt>
            <dd>
              {formatDaysRemaining(
                daysRemaining(new Date(summary.expiryDate)),
              )}
            </dd>
            <dt>Payment status</dt>
            <dd>{PAYMENT_STATUS_LABELS[summary.paymentStatus]}</dd>
          </dl>
          {summary.membershipStatus === "EXPIRED" && (
            <p className={shellStyles.notice}>Please see the front desk.</p>
          )}
        </>
      )}
      <p>
        <Link href="/member/payments">View your payments</Link>
      </p>

      <h2>Attendance</h2>
      {openSession && (
        <p>
          You&apos;re in the gym — checked in at{" "}
          {formatKolkataDateTime(openSession.checkInAt)}.
        </p>
      )}
      {recentVisits.length === 0 ? (
        <p>No attendance records yet.</p>
      ) : (
        <ul>
          {recentVisits.map((session) => (
            <li key={session.id}>
              {formatKolkataDate(session.checkInAt)} — Checked in{" "}
              {formatKolkataTime(session.checkInAt)} ·{" "}
              {session.checkOutAt
                ? `Checked out ${formatKolkataTime(session.checkOutAt)}`
                : "Still in the gym"}{" "}
              · {attendanceSourceLabel(session.source)}
            </li>
          ))}
        </ul>
      )}
      <p>
        <Link href="/member/attendance">View your attendance</Link>
      </p>
    </main>
  );
}
