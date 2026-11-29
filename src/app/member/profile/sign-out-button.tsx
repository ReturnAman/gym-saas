"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import shellStyles from "../member-shell.module.css";

/**
 * Member sign-out button (Phase 14C Slice 4, Unit 4).
 *
 * Calls the existing POST /api/member-auth/logout endpoint, which
 * revokes the session server-side and clears the cookie, then sends
 * the member to the sign-in page. The endpoint answers with JSON,
 * so the redirect happens here once the call succeeds. There is no
 * second logout mechanism: this button only calls that endpoint.
 */
export default function SignOutButton() {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setSigningOut(true);
    setFailed(false);
    try {
      const response = await fetch("/api/member-auth/logout", {
        method: "POST",
      });
      if (!response.ok) {
        setFailed(true);
        setSigningOut(false);
        return;
      }
      router.push("/member/sign-in");
      router.refresh();
    } catch {
      setFailed(true);
      setSigningOut(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={signOut}
        disabled={signingOut}
        className={shellStyles.secondaryAction}
      >
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
      {failed && <p>Sign-out didn&apos;t work. Please try again.</p>}
    </>
  );
}
