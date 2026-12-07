import Link from "next/link";

import { getMemberContext } from "@/lib/server/member-session";

import { MemberNav } from "./member-nav";
import styles from "./member-shell.module.css";

/**
 * Member shell — the server layout for every /member/* route
 * (Phase 14C Slice 4, Unit 1).
 *
 * The layout resolves the member session through the nullable
 * getMemberContext() and nothing else. It introduces no
 * authorization or entitlement behaviour: pages that need it keep
 * their own entitlement calls, the restricted page keeps its own
 * redirect, and the public pages (scan, sign-in, restricted) keep
 * their own recovery links. With no
 * session there is no gym header and no tab bar — the children
 * render in the dark shell alone. With a session the header shows
 * the active gym and the tab bar renders (the nav itself hides on
 * the sign-in, scan, and restricted pages).
 */
export default async function MemberLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const context = await getMemberContext();
  return (
    <div className={styles.shell}>
      {context ? (
        <header className={styles.topBar}>
          <Link href="/member" className={styles.gymName}>
            {context.organization.name}
          </Link>
        </header>
      ) : null}
      <MemberNav hasSession={context !== null} />
      {children}
    </div>
  );
}
