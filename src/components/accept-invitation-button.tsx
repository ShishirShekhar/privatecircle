"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function AcceptInvitationButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function accept() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/v1/invitations/${encodeURIComponent(token)}/accept`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; groupId?: string };
      if (!res.ok) {
        const message =
          data.code === "email_mismatch"
            ? "Sign in with the Google account that received this invitation."
            : data.code === "expired"
              ? "This invitation has expired."
              : data.code === "already_accepted"
                ? "This invitation has already been accepted."
                : data.error ?? "Invitation cannot be accepted.";
        throw new Error(message);
      }
      router.push(data.groupId ? `/groups/${data.groupId}` : "/dashboard");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invitation cannot be accepted.");
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {error && <p role="alert" className="form-error" style={{ margin: 0 }}>{error}</p>}
      <button className="button" disabled={busy} onClick={accept}>
        {busy ? "Joining…" : "Accept invitation"}
      </button>
    </div>
  );
}
