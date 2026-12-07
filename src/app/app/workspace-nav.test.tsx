/**
 * WorkspaceNav — the pill itself. Pins: the current page gets
 * aria-current="page" (exact for the dashboard, prefix for the
 * rest, so the QR page keeps Attendance active), inactive items
 * carry no aria-current, and every item links to its href.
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

import { WorkspaceNav } from "./workspace-nav";
import type { WorkspaceNavItem } from "./workspace-nav-items";

const ITEMS: WorkspaceNavItem[] = [
  { href: "/app/org", label: "Dashboard", exact: true },
  { href: "/app/org/members", label: "Members" },
  { href: "/app/org/attendance", label: "Attendance" },
  { href: "/app/org/reports", label: "Reports" },
];

function renderNav(pathname: string): string {
  mockUsePathname.mockReturnValue(pathname);
  return renderToString(<WorkspaceNav items={ITEMS} />);
}

describe("WorkspaceNav", () => {
  it("marks the current page with aria-current and links every item", () => {
    const html = renderNav("/app/org/members");
    expect(html).toContain('href="/app/org/members"');
    expect(html).toContain('href="/app/org"');
    expect(html).toContain('href="/app/org/attendance"');
    expect(html).toContain('href="/app/org/reports"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("keeps Attendance active on its QR sub-page", () => {
    const html = renderNav("/app/org/attendance/qr");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/href="\/app\/org\/attendance"[^>]*aria-current="page"/);
  });

  it("keeps the dashboard active only on its exact path", () => {
    const onDashboard = renderNav("/app/org");
    expect(onDashboard.match(/aria-current="page"/g)).toHaveLength(1);
    expect(onDashboard).toMatch(
      /href="\/app\/org"[^>]*aria-current="page"/,
    );
    const onMembers = renderNav("/app/org/members");
    expect(onMembers).not.toMatch(
      /href="\/app\/org"[^>]*aria-current="page"/,
    );
  });
});
