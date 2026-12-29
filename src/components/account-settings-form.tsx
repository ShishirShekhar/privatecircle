"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function AccountSettingsForm({
  email,
  initialDisplayName,
  initialNotificationsEnabled,
  ownedBlockingGroupCount,
}: {
  email: string;
  initialDisplayName: string;
  initialNotificationsEnabled: boolean;
  ownedBlockingGroupCount: number;
}) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [notificationsEnabled, setNotificationsEnabled] = useState(initialNotificationsEnabled);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [busy, setBusy] = useState<"profile" | "notifications" | "delete" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setBusy("profile");
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/v1/me/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not update profile.");
      setNotice("Display name saved.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update profile.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleNotifications(next: boolean) {
    setBusy("notifications");
    setError("");
    setNotice("");
    try {
      if (next && typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission().catch(() => undefined);
      }
      const res = await fetch("/api/v1/me/notifications", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ browserNotificationsEnabled: next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; browserNotificationsEnabled?: boolean };
      if (!res.ok) throw new Error(data.error ?? "Could not update notification preference.");
      setNotificationsEnabled(Boolean(data.browserNotificationsEnabled));
      setNotice(next ? "Browser notifications enabled (no message bodies are shown)." : "Browser notifications disabled.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update notification preference.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteAccount(event: React.FormEvent) {
    event.preventDefault();
    setBusy("delete");
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/v1/me/delete", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not delete account.");
      router.push("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete account.");
      setBusy(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && <p role="alert" className="form-error" style={{ margin: 0 }}>{error}</p>}
      {notice && <p role="status" style={{ margin: 0, color: "#116b4b", fontSize: 13 }}>{notice}</p>}

      <form className="group-form feature" style={{ marginTop: 0 }} onSubmit={saveProfile}>
        <h2 style={{ margin: "0 0 8px" }}>Profile</h2>
        <p style={{ margin: "0 0 12px", fontSize: 13 }}>Signed in with verified Google email: <strong>{email}</strong></p>
        <label>
          Display name
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required minLength={2} maxLength={60} />
        </label>
        <button className="button form-submit" type="submit" disabled={busy === "profile"}>
          {busy === "profile" ? "Saving…" : "Save profile"}
        </button>
      </form>

      <section className="feature" style={{ display: "grid", gap: 10 }}>
        <h2 style={{ margin: 0 }}>Notifications &amp; privacy</h2>
        <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={notificationsEnabled}
            disabled={busy === "notifications"}
            onChange={(e) => toggleNotifications(e.target.checked)}
          />
          Browser notifications (&ldquo;New activity in [group]&rdquo; — never includes message text)
        </label>
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
          Online presence and read receipts are always enabled in PrivateCircle v1.
        </p>
      </section>

      <form className="group-form security-note" style={{ margin: 0, maxWidth: "none" }} onSubmit={deleteAccount}>
        <h2 style={{ margin: "0 0 8px", color: "#8c2f2f" }}>Delete account</h2>
        {ownedBlockingGroupCount > 0 ? (
          <p style={{ margin: 0, fontSize: 13 }}>
            You currently own <strong>{ownedBlockingGroupCount}</strong> active or pending-deletion{" "}
            {ownedBlockingGroupCount === 1 ? "group" : "groups"}. Transfer ownership or delete them before deleting your account.
          </p>
        ) : (
          <>
            <p style={{ margin: "0 0 12px", fontSize: 13 }}>
              This revokes all sessions, devices, and group memberships immediately. Already sent encrypted messages remain in group history.
            </p>
            <label style={{ color: "#65552f" }}>
              Type <strong>{email}</strong> to confirm
              <input
                type="email"
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                required
                placeholder={email}
              />
            </label>
            <button
              className="button form-submit"
              type="submit"
              disabled={busy === "delete" || confirmEmail.trim().toLowerCase() !== email.trim().toLowerCase()}
              style={{ background: "#a33737" }}
            >
              {busy === "delete" ? "Deleting account…" : "Delete my account"}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
