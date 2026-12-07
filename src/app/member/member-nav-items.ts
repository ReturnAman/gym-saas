/**
 * Member bottom-tab navigation items (Phase 14C Slice 4, Unit 1).
 *
 * The five approved tabs, in order. Home is exact; the rest stay
 * active on their sub-pages. Two mapping rules are deliberate:
 *
 * - Check-in stays active on /member/scan: scanning is part of the
 *   check-in flow (the scan page's own escape link goes to
 *   /member/check-in). The tab bar itself does not render on the
 *   scan page (see MEMBER_NAV_HIDDEN_PATHS) — this rule keeps the
 *   tab correct on any page where the bar does render.
 * - More stays active on its destinations, /member/payments and
 *   /member/profile, so the tab reflects where the member is.
 *
 * Visibility reuses nothing from authorization: hiding a tab is
 * presentation only; the backend remains the boundary (a direct
 * URL still renders the page's own entitlement behaviour).
 */
export interface MemberNavItem {
  href: string;
  label: string;
  exact?: boolean;
}

export const MEMBER_NAV_ITEMS: MemberNavItem[] = [
  { href: "/member", label: "Home", exact: true },
  { href: "/member/check-in", label: "Check-in" },
  { href: "/member/attendance", label: "Attendance" },
  { href: "/member/membership", label: "Membership" },
  { href: "/member/more", label: "More" },
];

/**
 * Whether a tab is active for a pathname. Mirrors the workspace
 * nav's rule (exact for the home tab, prefix for the rest) plus the
 * two cross-route mappings above.
 */
export function isMemberNavItemActive(
  pathname: string,
  item: MemberNavItem,
): boolean {
  if (item.href === "/member/check-in") {
    return (
      pathname === "/member/check-in" ||
      pathname.startsWith("/member/check-in/") ||
      pathname === "/member/scan" ||
      pathname.startsWith("/member/scan/")
    );
  }
  if (item.href === "/member/more") {
    return (
      pathname === "/member/more" ||
      pathname.startsWith("/member/more/") ||
      pathname === "/member/payments" ||
      pathname.startsWith("/member/payments/") ||
      pathname === "/member/profile" ||
      pathname.startsWith("/member/profile/")
    );
  }
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * The routes where the bottom tab bar stays hidden even with a
 * session. Sign-in is the auth flow, scan is the camera flow, and
 * restricted is the paused-gym notice — none of them is a tab
 * destination, and each page already carries its own recovery
 * links. The bar renders nothing without a session regardless of
 * route; this list is the additional per-route rule.
 */
export const MEMBER_NAV_HIDDEN_PATHS: readonly string[] = [
  "/member/sign-in",
  "/member/scan",
  "/member/restricted",
];

export function isMemberNavHidden(pathname: string): boolean {
  return MEMBER_NAV_HIDDEN_PATHS.some(
    (hidden) => pathname === hidden || pathname.startsWith(`${hidden}/`),
  );
}
