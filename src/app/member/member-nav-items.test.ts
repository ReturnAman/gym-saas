import { describe, expect, it } from "vitest";

import {
  MEMBER_NAV_ITEMS,
  isMemberNavHidden,
  isMemberNavItemActive,
} from "./member-nav-items";

function activeLabels(pathname: string): string[] {
  return MEMBER_NAV_ITEMS.filter((item) =>
    isMemberNavItemActive(pathname, item),
  ).map((item) => item.label);
}

describe("member nav items", () => {
  it("lists the five approved tabs in order", () => {
    expect(MEMBER_NAV_ITEMS.map((item) => item.label)).toEqual([
      "Home",
      "Check-in",
      "Attendance",
      "Membership",
      "More",
    ]);
    expect(MEMBER_NAV_ITEMS.map((item) => item.href)).toEqual([
      "/member",
      "/member/check-in",
      "/member/attendance",
      "/member/membership",
      "/member/more",
    ]);
    expect(MEMBER_NAV_ITEMS[0]!.exact).toBe(true);
  });

  it("activates exactly one tab for every member route", () => {
    const cases: [string, string][] = [
      ["/member", "Home"],
      ["/member/check-in", "Check-in"],
      ["/member/scan", "Check-in"],
      ["/member/attendance", "Attendance"],
      ["/member/membership", "Membership"],
      ["/member/more", "More"],
      ["/member/payments", "More"],
      ["/member/profile", "More"],
    ];
    for (const [pathname, label] of cases) {
      expect(activeLabels(pathname)).toEqual([label]);
    }
  });

  it("keeps Home active only on its exact path", () => {
    expect(isMemberNavItemActive("/member", MEMBER_NAV_ITEMS[0]!)).toBe(true);
    expect(
      isMemberNavItemActive("/member/attendance", MEMBER_NAV_ITEMS[0]!),
    ).toBe(false);
  });

  it("keeps a tab active on its sub-pages", () => {
    // No sub-pages exist yet; the prefix rule keeps the tab active
    // when one lands, the way Attendance stays active on the staff
    // QR page.
    expect(
      isMemberNavItemActive(
        "/member/attendance/history",
        MEMBER_NAV_ITEMS[2]!,
      ),
    ).toBe(true);
    expect(
      isMemberNavItemActive("/member/membership/2026", MEMBER_NAV_ITEMS[3]!),
    ).toBe(true);
  });

  it("hides the bar on the sign-in, scan, and restricted pages", () => {
    for (const pathname of [
      "/member/sign-in",
      "/member/scan",
      "/member/restricted",
    ]) {
      expect(isMemberNavHidden(pathname)).toBe(true);
    }
  });

  it("does not hide the bar on tab destinations", () => {
    for (const pathname of [
      "/member",
      "/member/check-in",
      "/member/attendance",
      "/member/membership",
      "/member/more",
      "/member/payments",
      "/member/profile",
    ]) {
      expect(isMemberNavHidden(pathname)).toBe(false);
    }
  });
});
