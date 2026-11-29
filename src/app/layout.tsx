import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "gym-saas",
  description: "Multi-tenant SaaS platform for gyms and fitness studios.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "gym-saas",
  },
  icons: {
    icon: "/icon.svg",
    // iOS home-screen icon: the 192px PNG (iOS expects 180px and scales).
    apple: "/icons/icon-192.png",
  },
};

// PWA entry metadata (docs/08-PWA.md §41): explicit viewport and the
// near-black theme color from the approved design tokens
// (docs/ui-design-system.md). viewportFit cover lets the member
// bottom tab bar read the real safe-area inset in standalone PWA
// mode (Phase 14C Slice 4, Unit 1); without it
// env(safe-area-inset-bottom) is 0. No service worker exists yet —
// see the manifest notes and docs/deployment-runbook.md; do not
// claim offline behaviour until one is implemented and reviewed.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#050505",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider>{children}</ClerkProvider>
      </body>
    </html>
  );
}
