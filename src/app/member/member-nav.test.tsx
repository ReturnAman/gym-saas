/**
 * MemberNav — the bottom tab bar. Pins: exactly one tab carries
 * aria-current="page" on every tab destination, More stays active
 * on its payment and profile destinations, the bar renders nothing
 * without a member session, and nothing on the sign-in, scan, and
 * restricted pages even with a session. (Check-in active on
 * /member/scan is pinned in member-nav-items.test.ts, where the
 * matching rule lives — the bar itself does not render on the scan
 * page.)
 */
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { mockUsePathname } = vi.hoisted(() => ({
  mockUsePathname: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: mockUsePathname,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
    [key: string]: unknown;
  }) => (
    <a href={href} className={className} {...rest}>
      {children}
    </a>
  ),
}));

import { MemberNav } from "./member-nav";

function renderNav(pathname: string, hasSession = true): string {
  mockUsePathname.mockReturnValue(pathname);
  return renderToString(<MemberNav hasSession={hasSession} />);
}

describe("MemberNav", () => {
  it("marks the current tab with aria-current and links every tab", () => {
    const html = renderNav("/member/attendance");
    for (const href of [
      "/member",
      "/member/check-in",
      "/member/attendance",
      "/member/membership",
      "/member/more",
    ]) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/href="\/member\/attendance"[^>]*aria-current="page"/);
  });

  it("keeps Home active only on its exact path", () => {
    const onHome = renderNav("/member");
    expect(onHome).toMatch(/href="\/member"[^>]*aria-current="page"/);
    const onAttendance = renderNav("/member/attendance");
    expect(onAttendance).not.toMatch(
      /href="\/member"[^>]*aria-current="page"/,
    );
  });

  it("keeps More active on its payment and profile destinations", () => {
    for (const pathname of ["/member/payments", "/member/profile"]) {
      const html = renderNav(pathname);
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      expect(html).toMatch(/href="\/member\/more"[^>]*aria-current="page"/);
    }
  });

  it("renders nothing without a member session", () => {
    expect(renderNav("/member", false)).toBe("");
    expect(renderNav("/member/attendance", false)).toBe("");
  });

  it("renders nothing on the sign-in, scan, and restricted pages", () => {
    for (const pathname of [
      "/member/sign-in",
      "/member/scan",
      "/member/restricted",
    ]) {
      expect(renderNav(pathname, true)).toBe("");
    }
  });
});
