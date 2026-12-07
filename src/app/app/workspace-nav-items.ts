import type { Role } from "@prisma/client";

import { canViewAttendance } from "@/lib/server/attendance";
import { getMemberPermissions } from "@/lib/server/members";
import { canViewJoinRequests } from "@/lib/server/member-join-requests";
import { canVerifyPaymentClaim } from "@/lib/server/payment-claims";
import { canViewReports } from "@/lib/server/reports";
import { getStaffPermissions } from "@/lib/server/staff";

/**
 * One workspace navigation item. `href` is the destination; `exact`
 * means the item is active only on that exact path (the dashboard),
 * while other items stay active on their sub-pages — Attendance stays
 * active on the QR page, Members on a member detail page.
 */
export interface WorkspaceNavItem {
  href: string;
  label: string;
  exact?: boolean;
}

const ALL_ITEMS: WorkspaceNavItem[] = [
  { href: "/app/org", label: "Dashboard", exact: true },
  { href: "/app/org/members", label: "Members" },
  { href: "/app/org/attendance", label: "Attendance" },
  { href: "/app/org/payment-claims", label: "Payment claims" },
  { href: "/app/org/reports", label: "Reports" },
  { href: "/app/org/join-requests", label: "Pending members" },
  { href: "/app/org/staff", label: "Staff" },
  { href: "/app/org/settings", label: "Settings" },
];

/**
 * The workspace navigation items visible to a role.
 *
 * Visibility reuses the same authorization helpers the pages and
 * services already enforce — hiding an item is presentation only;
 * the backend remains the boundary (a direct URL still renders the
 * page's own denial or money-free variant). Subscription is
 * deliberately not an item: it stays reachable from the dashboard's
 * trial and offer area. The QR page is part of Attendance, not a
 * separate item.
 */
export function getWorkspaceNavItems(role: Role): WorkspaceNavItem[] {
  return ALL_ITEMS.filter((item) => {
    switch (item.href) {
      case "/app/org/members":
        return getMemberPermissions(role).canView;
      case "/app/org/attendance":
        return canViewAttendance(role);
      case "/app/org/payment-claims":
        return canVerifyPaymentClaim(role);
      case "/app/org/reports":
        return canViewReports(role);
      case "/app/org/join-requests":
        return canViewJoinRequests(role);
      case "/app/org/staff":
        return getStaffPermissions(role).canViewStaff;
      default:
        // Dashboard and Settings: every organization member may view
        // them (Settings is read-only for non-owners).
        return true;
    }
  });
}
