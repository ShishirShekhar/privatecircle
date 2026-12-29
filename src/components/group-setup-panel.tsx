"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EncryptedChatClient } from "@/components/encrypted-chat-client";
import type { MatrixConnectionParams } from "@/lib/matrix-browser-client";

type Props = {
  groupId: string;
  groupName: string;
  browserNotificationsEnabled: boolean;
  role: string;
  gatewayOrigin: string;
  deviceStatus: "unregistered" | "pending_verification" | "verified" | "revoked";
  identityReady: boolean;
  roomReady: boolean;
  dailyCodeReady: boolean;
  emailConfigured: boolean;
  latestEmailStatus: "pending" | "sending" | "sent" | "failed" | "expired" | null;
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
  const [connection, setConnection] = useState<MatrixConnectionParams | null>(null);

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
          ? "Matrix room and device identity are ready. Enter today's group code below to unlock encrypted chat."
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
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        validUntil?: string;
        deviceId?: string;
        matrixRoomId?: string;
        gatewayCredential?: string;
        matrixIdentity?: { userId: string; deviceId: string };
      };
      if (!res.ok) throw new Error(data.error ?? "Daily code validation failed.");
      setCode("");
      setUnlockedUntil(data.validUntil ?? props.validUntil);
      if (data.gatewayCredential && data.matrixRoomId && data.deviceId && data.matrixIdentity) {
        setConnection({
          gatewayOrigin: props.gatewayOrigin,
          gatewayCredential: data.gatewayCredential,
          groupId: props.groupId,
          deviceId: data.deviceId,
          matrixRoomId: data.matrixRoomId,
          matrixUserId: data.matrixIdentity.userId,
          matrixDeviceId: data.matrixIdentity.deviceId,
        });
      }
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Daily code validation failed.");
    } finally {
      setBusy(false);
    }
  }

  if (connection) {
    return (
      <EncryptedChatClient
        connection={connection}
        groupName={props.groupName}
        browserNotificationsEnabled={props.browserNotificationsEnabled}
        onLock={() => {
          setConnection(null);
          setNotice("Chat locked and in-memory gateway credential cleared.");
        }}
      />
    );
  }

  async function generateTodayCode() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${props.groupId}/daily-access/rotate`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; emailStatus?: string; localDate?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not generate today's code.");
      setNotice(
        data.emailStatus === "sent"
          ? `Today's code (${data.localDate}) was generated and emailed to owners/admins.`
          : `Today's code (${data.localDate}) was generated and queued in the encrypted local outbox (email provider not configured).`,
      );
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate today's code.");
    } finally {
      setBusy(false);
    }
  }

  const canProvision = props.deviceStatus === "verified" && (!props.identityReady || (!props.roomReady && props.role === "owner"));
  const canGenerateCode = !props.dailyCodeReady && (props.role === "owner" || props.role === "admin");
  const canEnterCode = props.deviceStatus === "verified" && props.identityReady && props.roomReady && props.dailyCodeReady;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section className="status-callout" style={{ margin: 0 }}>
        <strong>
          {unlockedUntil
            ? "Enter today's code to open this browser's live encrypted session."
            : props.deviceStatus !== "verified"
              ? "Device verification required."
              : !props.identityReady || !props.roomReady
                ? "Matrix room setup pending."
                : !props.dailyCodeReady
                  ? "Today's daily code is not ready yet."
                  : "Today's group code required."}
        </strong>
        <br />
        {unlockedUntil
          ? `This device holds an active grant until ${new Date(unlockedUntil).toLocaleString()}. Gateway credentials stay in memory only, so re-enter today's code to start the live Matrix E2EE session.`
          : props.deviceStatus !== "verified"
            ? "Register and verify this browser device before provisioning Matrix access or entering today's group code."
            : !props.identityReady || !props.roomReady
              ? "Provision this device's isolated Matrix identity and encrypted room so the daily-access gateway can verify traffic."
              : !props.dailyCodeReady
                ? "The previous day's code expired at midnight in this group's timezone. Generate today's code to queue it for the owner and admins."
                : props.emailConfigured
                  ? "Enter the current daily group code emailed to the owner/admins to authorize this device for today."
                  : "Enter today's daily group code. No RESEND_API_KEY is configured locally, so pending code emails stay encrypted in email_deliveries (run `npm run dev:outbox` in your terminal to read your local code)."}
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

      {canGenerateCode && (
        <div>
          <button className="button" disabled={busy} onClick={generateTodayCode}>
            {busy ? "Generating…" : "Generate today's code"}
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
            {busy ? "Checking…" : unlockedUntil ? "Start encrypted chat" : "Unlock today's access"}
          </button>
        </form>
      )}
    </div>
  );
}
