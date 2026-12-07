import Link from "next/link";

import { formatKolkataDateTime } from "@/lib/attendance";
import { requireEntitledMemberContext } from "@/lib/server/subscriptions";

import SignOutButton from "./sign-out-button";

/**
 * Member profile page (Phase 14C Slice 4, Unit 4).
 *
 * Everything here comes from the verified member session: the
 * entitlement wrapper resolves the session and the restricted-gym
 * redirect, and the identity and session details are the context's
 * own member, membership, organization, and session records — no
 * value from the request can steer them to another gym or another
 * member. There is no profile editing and no new data: the fields
 * are the ones the member home used to prove the session before
 * the real home landed. Money lives on the payments page, not
 * here.
 */
export default async function MemberProfilePage() {
  const context = await requireEntitledMemberContext();

  if (!context.member) {
    return (
      <main>
        <h1>Your profile</h1>
        <p>
          We couldn&apos;t load your member record. Please see the front
          desk.
        </p>
      </main>
    );
  }

  const { organization, member, membership, session } = context;

  return (
    <main>
      <h1>Your profile</h1>
      <p>{organization.name}</p>
      <dl>
        <dt>Member</dt>
        <dd>{member.name}</dd>
        <dt>Phone</dt>
        <dd>{member.phoneNumber}</dd>
        <dt>Role</dt>
        <dd>{membership.role}</dd>
        <dt>Session expires</dt>
        <dd>{formatKolkataDateTime(session.expiresAt.toISOString())}</dd>
      </dl>
      <SignOutButton />
      <p>
        <Link href="/member">Back to your gym home</Link>
      </p>
    </main>
  );
}
