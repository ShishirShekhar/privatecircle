"use client";

import { useEffect, useRef, useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
import {
  createEncryptedGroupClient,
  extractRoomMessages,
  inspectCryptoHealth,
  sendEncryptedGroupMessage,
  setupRecoveryKeyAndBackup,
  stopClientSafely,
  tryBootstrapCrossSigning,
  type CryptoHealth,
  type MatrixConnectionParams,
} from "@/lib/matrix-browser-client";
import type { ChatTimelineMessage } from "@/lib/matrix-browser-utils";

type ConnectionPhase = "initializing" | "syncing" | "ready" | "error";

export function EncryptedChatClient({
  connection,
  onLock,
}: {
  connection: MatrixConnectionParams;
  onLock: () => void;
}) {
  const clientRef = useRef<MatrixClient | null>(null);
  const [phase, setPhase] = useState<ConnectionPhase>("initializing");
  const [error, setError] = useState("");
  const [messages, setMessages] = useState<ChatTimelineMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [health, setHealth] = useState<CryptoHealth>({
    rustCryptoReady: false,
    roomEncrypted: false,
    crossSigningReady: false,
    secretStorageReady: false,
    keyBackupActive: false,
  });
  const [crossSigningNote, setCrossSigningNote] = useState<"idle" | "ready" | "uia_required" | "failed">("idle");
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [settingUpRecovery, setSettingUpRecovery] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let activeClient: MatrixClient | null = null;

    async function start() {
      setPhase("initializing");
      setError("");
      try {
        const sdk = await import("matrix-js-sdk");
        const client = await createEncryptedGroupClient(connection);
        if (cancelled) {
          stopClientSafely(client);
          return;
        }
        activeClient = client;
        clientRef.current = client;

        const refreshView = async () => {
          if (cancelled) return;
          setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
          const currentHealth = await inspectCryptoHealth(client, connection.matrixRoomId);
          if (!cancelled) setHealth(currentHealth);
        };

        client.on(sdk.ClientEvent.Sync, (syncState) => {
          if (cancelled) return;
          if (syncState === sdk.SyncState.Prepared || syncState === sdk.SyncState.Syncing) {
            setPhase("ready");
            void refreshView();
          } else if (syncState === sdk.SyncState.Error) {
            setError("Lost connection to the Matrix authorization gateway.");
          }
        });

        client.on(sdk.RoomEvent.Timeline, (_event, room) => {
          if (cancelled || room?.roomId !== connection.matrixRoomId) return;
          setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
        });

        client.on(sdk.MatrixEventEvent.Decrypted, () => {
          if (cancelled) return;
          setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
        });

        setPhase("syncing");
        await client.startClient({ initialSyncLimit: 30 });
      } catch (cause) {
        if (!cancelled) {
          setPhase("error");
          setError(cause instanceof Error ? cause.message : "Could not initialize Matrix encryption.");
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
      clientRef.current = null;
      stopClientSafely(activeClient);
    };
  }, [connection, retryCount]);

  async function handleSend(event: React.FormEvent) {
    event.preventDefault();
    const client = clientRef.current;
    if (!client || !draft.trim()) return;
    setSending(true);
    setError("");
    try {
      await sendEncryptedGroupMessage(client, connection.matrixRoomId, draft);
      setDraft("");
      setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Message could not be encrypted and sent.");
    } finally {
      setSending(false);
    }
  }

  async function handleRecoverySetup() {
    const client = clientRef.current;
    if (!client) return;
    setSettingUpRecovery(true);
    setError("");
    try {
      const result = await setupRecoveryKeyAndBackup(client);
      setRecoveryKey(result.encodedRecoveryKey);
      setHealth(await inspectCryptoHealth(client, connection.matrixRoomId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not set up recovery key backup.");
    } finally {
      setSettingUpRecovery(false);
    }
  }

  async function handleCrossSigning() {
    const client = clientRef.current;
    if (!client) return;
    setError("");
    const result = await tryBootstrapCrossSigning(client);
    setCrossSigningNote(result);
    setHealth(await inspectCryptoHealth(client, connection.matrixRoomId));
  }

  function handleLock() {
    stopClientSafely(clientRef.current);
    clientRef.current = null;
    setRecoveryKey(null);
    onLock();
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section className="status-callout" style={{ margin: 0, display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <strong>
            {phase === "initializing"
              ? "Initializing Rust/WASM cryptography…"
              : phase === "syncing"
                ? "Syncing encrypted room via gateway…"
                : phase === "error"
                  ? "Encryption setup failed."
                  : health.roomEncrypted
                    ? "End-to-end encrypted (Megolm)"
                    : "Connected — waiting to confirm room encryption"}
          </strong>
          <div style={{ marginTop: 6, fontSize: 12 }}>
            Rust crypto: {health.rustCryptoReady ? "ready" : "initializing"} ·
            Key backup: {health.keyBackupActive ? "active" : "not set up"} ·
            Cross-signing: {health.crossSigningReady ? "ready" : crossSigningNote === "uia_required" ? "UIA required" : "pending"}
          </div>
        </div>
        <button className="button secondary" type="button" onClick={handleLock} style={{ padding: "8px 14px", fontSize: 12 }}>
          Lock chat
        </button>
      </section>

      {error && (
        <div role="alert" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <p className="form-error" style={{ margin: 0 }}>{error}</p>
          {phase === "error" && (
            <button className="button secondary" type="button" onClick={() => setRetryCount((n) => n + 1)} style={{ padding: "6px 12px", fontSize: 12 }}>
              Retry connection
            </button>
          )}
        </div>
      )}

      {phase === "ready" && (
        <section className="feature" style={{ display: "flex", gap: 10, flexWrap: "wrap", padding: 14 }}>
          {!health.keyBackupActive && (
            <button className="button secondary" type="button" disabled={settingUpRecovery} onClick={handleRecoverySetup} style={{ padding: "8px 14px", fontSize: 12 }}>
              {settingUpRecovery ? "Generating key…" : "Set up recovery key & backup"}
            </button>
          )}
          {!health.crossSigningReady && (
            <button className="button secondary" type="button" onClick={handleCrossSigning} style={{ padding: "8px 14px", fontSize: 12 }}>
              Initialize cross-signing
            </button>
          )}
          {crossSigningNote === "uia_required" && (
            <span style={{ fontSize: 12, color: "#65552f", alignSelf: "center" }}>
              Homeserver requires interactive auth for cross-signing upload (tracked as the next gateway compatibility item).
            </span>
          )}
        </section>
      )}

      {recoveryKey && (
        <section className="security-note" style={{ margin: 0 }}>
          <strong>Save this recovery key offline now.</strong> It is not sent to PrivateCircle&apos;s servers and will not be shown again:
          <pre style={{ marginTop: 8, padding: 10, background: "#fff", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>{recoveryKey}</pre>
          <button className="text-button" type="button" onClick={() => setRecoveryKey(null)} style={{ marginTop: 6, padding: 0, fontSize: 12 }}>
            I&apos;ve saved it — hide key
          </button>
        </section>
      )}

      <section className="feature" style={{ display: "grid", gap: 12, minHeight: 240, maxHeight: 420, overflowY: "auto" }}>
        {messages.length === 0 ? (
          <p style={{ color: "var(--muted)", fontSize: 13 }}>
            {phase === "ready" ? "No decrypted messages yet. Send the first encrypted message below." : "Waiting for encrypted room sync…"}
          </p>
        ) : (
          messages.map((message) => (
            <div
              key={message.eventId}
              className={message.isMine ? "bubble mine" : "bubble"}
              style={{ marginTop: 0, opacity: message.decryptionError ? 0.75 : 1 }}
            >
              <div style={{ fontSize: 10, opacity: 0.75, marginBottom: 4 }}>
                {message.isMine ? "You" : message.sender} · {new Date(message.timestamp).toLocaleTimeString()}
              </div>
              <div>{message.body}</div>
            </div>
          ))
        )}
      </section>

      <form onSubmit={handleSend} style={{ display: "flex", gap: 10 }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={health.roomEncrypted ? "Write an encrypted message…" : "Waiting for encryption confirmation…"}
          disabled={phase !== "ready" || !health.roomEncrypted || sending}
          style={{ flex: 1, padding: "12px 14px", border: "1px solid #d9e2db", borderRadius: 999, background: "white" }}
        />
        <button className="button" type="submit" disabled={phase !== "ready" || !health.roomEncrypted || sending || !draft.trim()}>
          {sending ? "Sending…" : "Send"}
        </button>
      </form>
    </div>
  );
}
