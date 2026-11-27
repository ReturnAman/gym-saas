import Link from "next/link";

import { requireOrganizationContext } from "@/lib/server/authorization";

import { getWorkspaceNavItems } from "./workspace-nav-items";
import { WorkspaceNav } from "./workspace-nav";
import styles from "./workspace-shell.module.css";

/**
 * Workspace shell — the server layout for every /app/* route.
 *
 * Loads the caller's organization context: authentication and
 * membership only, NOT the subscription entitlement check. The
 * entitled variant redirects restricted gyms to /app/subscription,
 * and this layout wraps that page, so using it here would redirect
 * a restricted owner away from the very page that lets them fix it.
 * Each page keeps its own entitlement guard.
 *
 * The layout renders the brand, the role-filtered pill navigation,
 * and the gym name + role. It contains no authorization logic of
 * its own beyond the context read — hiding a navigation item is
 * presentation only; the backend stays the boundary.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { organization, membership } = await requireOrganizationContext();
  const items = getWorkspaceNavItems(membership.role);

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <Link
          href="/app/org"
          className={styles.brand}
          aria-label="Gym SaaS — workspace home"
        >
          <span className={styles.brandMark} aria-hidden="true">
            G
          </span>
          <span className={styles.brandName}>gymsaas</span>
        </Link>
        <WorkspaceNav items={items} />
        <div className={styles.profile}>
          <span className={styles.gymName}>{organization.name}</span>
          <span className={styles.roleBadge}>{membership.role}</span>
        </div>
      </header>
      {children}
    </div>
  );
}
