import Link from "next/link";

import {
  MEMBERSHIP_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  PLAN_LABELS,
  formatDate,
  startOfUtcDay,
} from "@/lib/members";
import { requireEntitledMemberContext } from "@/lib/server/subscriptions";
import {
  getOwnMembershipSummary,
  memberClaimScope,
} from "@/lib/server/payment-claims";

import shellStyles from "../member-shell.module.css";

const MS_PER_DAY = 86_400_000;

/**
 * Days left on a membership, counted the same way the membership
 * status is derived (deriveMembershipStatus): whole UTC days from
 * today to the expiry day. Never negative — an expired membership
 * has 0 days left and the expired notice carries the state.
 * Mirrors the home page's helper; the two pages are kept in sync
 * until a shared helper is approved.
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
 * Member membership page (Phase 14C Slice 4, Unit 3).
 *
 * Everything here is scoped by the verified member session: the
 * entitlement wrapper resolves the session and the restricted-gym
 * redirect, the claim scope is translated from that context in
 * exactly one place, and the summary read takes that scope — no
 * value from the request can steer them to another gym or another
 * member. Money amounts live on the payments page, not here; this
 * page shows only the membership and its payment status.
 */
export default async function MemberMembershipPage() {
  const context = await requireEntitledMemberContext();

  if (!context.member) {
    return (
      <main>
        <h1>Your membership</h1>
        <p>
          We couldn&apos;t load your member record. Please see the front
          desk.
        </p>
      </main>
    );
  }

  const scope = memberClaimScope(context);
  const summary = await getOwnMembershipSummary(scope);

  return (
    <main>
      <h1>Your membership</h1>
      <p>{context.organization.name}</p>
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
            <dt>Start date</dt>
            <dd>{formatDate(new Date(summary.startDate))}</dd>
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
      <p>
        <Link href="/member">Back to your gym home</Link>
      </p>
    </main>
  );
}
