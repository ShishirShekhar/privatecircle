"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Props = {
  groupId: string;
  role: string;
  deviceStatus: "unregistered" | "pending_verification" | "verified" | "revoked";
  identityReady: boolean;
  roomReady: boolean;
  dailyCodeReady: boolean;
  accessStatus: "blocked" | "required" | "valid" | "expired";
  localDate: string | null;
  validUntil: string | null;
};

export function GroupSetupPanel(props: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [code, setCode] = useState("");
  const [unlockedUntil, setUnlockedUntil] = useState<string | null>(props.accessStatus === "valid" ? props.validUntil : null);

  async function provisionGroup() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${props.groupId}/provision`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; roomReady?: boolean; deviceIdentityReady?: boolean };
      if (!res.ok) throw new Error(data.error ?? "Could not provision Matrix access.");
      setNotice(
        data.roomReady
          ? "Matrix room and device identity are ready. Enter today's group code below to authorize this device."
          : "Your device Matrix identity is ready. Waiting for the group owner to initialize the encrypted room.",
      );
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not provision Matrix access.");
    } finally {
      setBusy(false);
    }
  }

  async function submitDailyCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${props.groupId}/daily-access/validate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; validUntil?: string };
      if (!res.ok) throw new Error(data.error ?? "Daily code validation failed.");
      setCode("");
      setUnlockedUntil(data.validUntil ?? props.validUntil);
      setNotice("Daily access granted for this device. Chat remains closed until browser-side Matrix E2EE is connected.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Daily code validation failed.");
    } finally {
      setBusy(false);
    }
  }

  const canProvision = props.deviceStatus === "verified" && (!props.identityReady || (!props.roomReady && props.role === "owner"));
  const canEnterCode = props.deviceStatus === "verified" && props.identityReady && props.roomReady && props.dailyCodeReady && !unlockedUntil;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section className="status-callout" style={{ margin: 0 }}>
        <strong>
          {unlockedUntil
            ? "Daily access verified — client chat setup pending."
            : props.deviceStatus !== "verified"
              ? "Device verification required."
              : !props.identityReady || !props.roomReady
                ? "Matrix room setup pending."
                : "Today's group code required."}
        </strong>
        <br />
        {unlockedUntil
          ? `This device is authorized until ${new Date(unlockedUntil).toLocaleString()}. Chat access stays closed until browser-side matrix-js-sdk encryption and cross-signing are connected.`
          : props.deviceStatus !== "verified"
            ? "Register and verify this browser device before provisioning Matrix access or entering today's group code."
            : !props.identityReady || !props.roomReady
              ? "Provision this device's isolated Matrix identity and encrypted room so the daily-access gateway can verify traffic."
              : "Enter the current daily group code shared by the owner or an admin to authorize this device for today."}
      </section>

      {error && <p role="alert" className="form-error" style={{ margin: 0 }}>{error}</p>}
      {notice && <p role="status" style={{ margin: 0, color: "#116b4b", fontSize: 13 }}>{notice}</p>}

      {props.deviceStatus !== "verified" && (
        <div>
          <Link className="button" href="/devices">Set up this device</Link>
        </div>
      )}

      {canProvision && (
        <div>
          <button className="button" disabled={busy} onClick={provisionGroup}>
            {busy ? "Provisioning…" : !props.roomReady && props.role === "owner" ? "Initialize Matrix room & device" : "Provision this device"}
          </button>
        </div>
      )}

      {canEnterCode && (
        <form className="group-form" style={{ marginTop: 0 }} onSubmit={submitDailyCode}>
          <label>
            Daily group code {props.localDate ? `(${props.localDate})` : ""}
            <input
              name="code"
              autoComplete="off"
              spellCheck={false}
              required
              minLength={15}
              maxLength={32}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button className="button form-submit" disabled={busy}>
            {busy ? "Checking…" : "Unlock today's access"}
          </button>
        </form>
      )}
    </div>
  );
}
