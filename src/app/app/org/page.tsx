import Link from "next/link";

import { formatInr } from "@/lib/members";
import { canVerifyPaymentClaim } from "@/lib/server/payment-claims";
import { getReportSummary } from "@/lib/server/reports";
import {
  getOwnerSubscriptionView,
  requireEntitledOrganizationContext,
  shouldShowOfferPrompt,
  trialRemainingMs,
} from "@/lib/server/subscriptions";
import {
  dismissOfferPromptAction,
  requestOfferAction,
} from "../subscription/actions";
import styles from "./org.module.css";

/**
 * The organization's dashboard.
 *
 * Requires authentication AND organization membership AND an active
 * entitlement: restricted gyms are redirected to /app/subscription by
 * requireEntitledOrganizationContext before anything renders. The
 * organization is derived from server-side membership data only — no
 * client-provided organization ID or role is accepted as authoritative.
 *
 * The trial banner below is server-rendered from stored timestamps:
 * remaining time is computed here, never from browser state. The
 * final-48-hour offer prompt appears only while the trial is live and
 * inside its window, only when no offer request is pending, and only
 * until the owner dismisses it.
 *
 * Presentation only: every value on this page comes from
 * getReportSummary and getOwnerSubscriptionView, unchanged. The
 * navigation lives in the workspace shell layout; the role is shown
 * there, not here. The pending-claims line is hidden from TRAINER —
 * the queue denies them — while the expiring-memberships line stays
 * visible to every role.
 */

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
});

export default async function OrganizationPage() {
  const { organization, membership, user } =
    await requireEntitledOrganizationContext();
  const [view, report] = await Promise.all([
    getOwnerSubscriptionView(organization.id),
    getReportSummary(user.id),
  ]);
  const { subscription, state } = view;
  const now = new Date();
  const remaining = trialRemainingMs(subscription, now);
  const remainingDays =
    remaining === null ? null : Math.floor(remaining / (24 * 60 * 60_000));
  const pendingOffer = view.offers.find(
    (offer) => offer.status === "REQUESTED",
  );
  const approvedOffer = view.offers.find(
    (offer) => offer.status === "APPROVED",
  );
  // One shared rule with /app/subscription (shouldShowOfferPrompt):
  // window + no pending/approved offer + not dismissed + OWNER. The
  // prompt used to be computed inline here and drifted from the
  // subscription page — a dismissed prompt reappeared there.
  const showOfferPrompt = shouldShowOfferPrompt(
    subscription,
    view.offers,
    membership.role === "OWNER",
    now,
  );
  // The pending-claims line links to a queue TRAINER cannot open, so
  // it is hidden from them; the expiring-memberships line stays.
  const showNeedsAttention =
    report.members.expiring > 0 ||
    (canVerifyPaymentClaim(membership.role) && report.pendingClaims > 0);

  return (
    <main>
      <div className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{organization.name}</h1>
      </div>

      {state === "TRIAL_ACTIVE" && subscription?.trialEndsAt && (
        <section className={styles.panel} aria-label="Free trial">
          <h2>Free trial</h2>
          <p>
            Your trial ends on {dateFormat.format(subscription.trialEndsAt)}.
          </p>
          {remainingDays !== null && (
            <p>
              You have {remainingDays} day{remainingDays === 1 ? "" : "s"}{" "}
              left in your free trial.
            </p>
          )}
          <p>
            <Link href="/app/subscription" className={styles.panelLink}>
              View subscription
            </Link>
          </p>
        </section>
      )}

      {state === "ACTIVE" && subscription?.paidThroughAt && (
        <p className={styles.statusLine}>
          Subscription paid through{" "}
          {dateFormat.format(subscription.paidThroughAt)}.{" "}
          <Link href="/app/subscription" className={styles.panelLink}>
            View subscription
          </Link>
        </p>
      )}

      {pendingOffer && (
        <p className={styles.statusLine}>
          Your offer request is awaiting administrator review.{" "}
          <Link href="/app/subscription" className={styles.panelLink}>
            View subscription
          </Link>
        </p>
      )}

      {approvedOffer && (
        <p className={styles.statusLine}>
          Approved offer: {approvedOffer.discountPercent}% off.{" "}
          <Link href="/app/subscription" className={styles.panelLink}>
            View subscription
          </Link>
        </p>
      )}

      {showOfferPrompt && (
        <section className={styles.panel} aria-label="Offer prompt">
          <h2>Like how things are running? Let&apos;s help you keep going.</h2>
          <div className={styles.buttonRow}>
            <form action={requestOfferAction}>
              <button type="submit" className={styles.button}>
                Unlock your best offer
              </button>
            </form>
            <form action={dismissOfferPromptAction}>
              <button type="submit" className={styles.secondaryButton}>
                Dismiss
              </button>
            </form>
          </div>
        </section>
      )}

      <section className={styles.section} aria-label="Today at a glance">
        <h2 className={styles.sectionTitle}>Today at a glance</h2>
        {report.members.total === 0 ? (
          <div className={styles.panel}>
            <p>
              No members yet. Add your first member to start tracking
              attendance and payments.
            </p>
            <div className={styles.buttonRow}>
              <Link href="/app/org/members/new" className={styles.button}>
                Add your first member
              </Link>
            </div>
          </div>
        ) : (
          <div className={styles.statGrid}>
            <div className={styles.statCard}>
              <p className={styles.statLabel}>Members</p>
              <p className={styles.statValue}>{report.members.total}</p>
              <p className={styles.statSub}>
                {report.members.active} active
              </p>
            </div>
            <div className={styles.statCard}>
              <p className={styles.statLabel}>Expiring within 7 days</p>
              <p className={styles.statValue}>{report.members.expiring}</p>
              <p className={styles.statSub}>
                {report.members.expired} expired
              </p>
            </div>
            <div className={styles.statCard}>
              <p className={styles.statLabel}>Check-ins today</p>
              <p className={styles.statValue}>{report.today.checkIns}</p>
              <p className={styles.statSub}>
                {report.today.openSessions} in the gym now
              </p>
            </div>
            {report.moneyVisible && report.outstanding && (
              <div className={styles.statCard}>
                <p className={styles.statLabel}>Outstanding</p>
                <p className={styles.statValue}>
                  {formatInr(report.outstanding.totalPaise)}
                </p>
                <p className={styles.statSub}>
                  from {report.outstanding.membersWithOutstanding} member
                  {report.outstanding.membersWithOutstanding === 1 ? "" : "s"}
                </p>
              </div>
            )}
          </div>
        )}
      </section>

      {showNeedsAttention && (
        <section
          className={`${styles.panel} ${styles.panelAttention}`}
          aria-label="Needs attention"
        >
          <h2>Needs attention</h2>
          {report.members.expiring > 0 && (
            <p>
              <Link
                href="/app/org/members?status=EXPIRING"
                className={styles.panelLink}
              >
                {report.members.expiring} membership
                {report.members.expiring === 1 ? "" : "s"} expiring soon
              </Link>{" "}
              — renew from the member page.
            </p>
          )}
          {canVerifyPaymentClaim(membership.role) &&
            report.pendingClaims > 0 && (
              <p>
                <Link
                  href="/app/org/payment-claims"
                  className={styles.panelLink}
                >
                  {report.pendingClaims} payment claim
                  {report.pendingClaims === 1 ? "" : "s"} awaiting
                  verification
                </Link>
              </p>
            )}
        </section>
      )}
    </main>
  );
}
