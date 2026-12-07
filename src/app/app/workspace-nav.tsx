"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { WorkspaceNavItem } from "./workspace-nav-items";
import styles from "./workspace-shell.module.css";

function isActive(pathname: string, item: WorkspaceNavItem): boolean {
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * The workspace pill navigation. A client component because the
 * active item comes from the current pathname. Items arrive already
 * filtered by role from the server layout; this component renders
 * them and nothing else.
 */
export function WorkspaceNav({ items }: { items: WorkspaceNavItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Workspace" className={styles.nav}>
      <ul className={styles.navList}>
        {items.map((item) => {
          const active = isActive(pathname, item);
          return (
            <li key={item.href} className={styles.navItem}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? `${styles.navLink} ${styles.navLinkActive}`
                    : styles.navLink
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
