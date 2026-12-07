"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  MEMBER_NAV_ITEMS,
  isMemberNavHidden,
  isMemberNavItemActive,
} from "./member-nav-items";
import styles from "./member-shell.module.css";

/**
 * Member bottom-tab navigation. A client component because the
 * active tab comes from the current pathname. The server layout
 * passes hasSession; this component renders nothing without a
 * member session and nothing on the sign-in, scan, and restricted
 * pages (the camera flow, the auth flow, and the paused-gym
 * notice). Exactly one tab carries aria-current="page" whenever
 * the bar renders.
 */
export function MemberNav({ hasSession }: { hasSession: boolean }) {
  const pathname = usePathname();
  if (!hasSession || isMemberNavHidden(pathname)) {
    return null;
  }
  return (
    <nav aria-label="Member" className={styles.tabBar}>
      <ul className={styles.tabList}>
        {MEMBER_NAV_ITEMS.map((item) => {
          const active = isMemberNavItemActive(pathname, item);
          return (
            <li key={item.href} className={styles.tabItem}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? `${styles.tabLink} ${styles.tabLinkActive}`
                    : styles.tabLink
                }
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
