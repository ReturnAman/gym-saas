import Link from "next/link";

import { requireEntitledMemberContext } from "@/lib/server/subscriptions";

/**
 * Member more page (Phase 14C Slice 4, Unit 3).
 *
 * A short list of the secondary member destinations. The entitlement
 * wrapper resolves the session and the restricted-gym redirect, so
 * the page is only reachable by a member of an operations-state
 * gym. Announcements are deferred and have no link here. The
 * profile destination is added in Unit 4.
 */
export default async function MemberMorePage() {
  await requireEntitledMemberContext();

  return (
    <main>
      <h1>More</h1>
      <ul>
        <li>
          <Link href="/member/payments">Payments</Link>
        </li>
        <li>
          <Link href="/member/profile">Profile</Link>
        </li>
      </ul>
      <p>
        <Link href="/member">Back to your gym home</Link>
      </p>
    </main>
  );
}
