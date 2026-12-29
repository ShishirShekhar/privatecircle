"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
import {
  createEncryptedGroupClient,
  editEncryptedGroupMessage,
  exportGroupRoomKeys,
  extractRoomMessages,
  extractRoomPresence,
  extractRoomTypingUsers,
  importGroupRoomKeys,
  inspectCryptoHealth,
  redactGroupMessage,
  restoreFromRecoveryKey,
  sendEncryptedGroupMessage,
  sendEncryptedReaction,
  sendLatestReadReceipt,
  sendTypingIndicator,
  setupRecoveryKeyAndBackup,
  stopClientSafely,
  tryBootstrapCrossSigning,
  type CryptoHealth,
  type MatrixConnectionParams,
  type RoomMemberPresence,
} from "@/lib/matrix-browser-client";
import {
  filterDecryptedMessages,
  formatContentFreeNotification,
  formatPresenceLabel,
  QUICK_REACTIONS,
  type ChatTimelineMessage,
} from "@/lib/matrix-browser-utils";

type ConnectionPhase = "initializing" | "syncing" | "ready" | "error";

export function EncryptedChatClient({
  connection,
  groupName,
  browserNotificationsEnabled,
  onLock,
}: {
  connection: MatrixConnectionParams;
  groupName: string;
  browserNotificationsEnabled: boolean;
  onLock: () => void;
}) {
  const clientRef = useRef<MatrixClient | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const initialSyncDoneRef = useRef(false);
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  const [phase, setPhase] = useState<ConnectionPhase>("initializing");
  const [error, setError] = useState("");
  const [messages, setMessages] = useState<ChatTimelineMessage[]>([]);
  const [presenceList, setPresenceList] = useState<RoomMemberPresence[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatTimelineMessage | null>(null);
  const [editing, setEditing] = useState<ChatTimelineMessage | null>(null);
  const [confirmRedactId, setConfirmRedactId] = useState<string | null>(null);
  const [health, setHealth] = useState<CryptoHealth>({
    rustCryptoReady: false,
    roomEncrypted: false,
    crossSigningReady: false,
    secretStorageReady: false,
    keyBackupActive: false,
  });
  const [crossSigningNote, setCrossSigningNote] = useState<"idle" | "ready" | "uia_required" | "failed">("idle");
  const [uiaStages, setUiaStages] = useState<string[]>([]);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [settingUpRecovery, setSettingUpRecovery] = useState(false);
  const [showKeyTools, setShowKeyTools] = useState(false);
  const [restoreInput, setRestoreInput] = useState("");
  const [keyToolBusy, setKeyToolBusy] = useState(false);
  const [keyToolNotice, setKeyToolNotice] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  const visibleMessages = useMemo(() => filterDecryptedMessages(messages, searchQuery), [messages, searchQuery]);
  const messageById = useMemo(() => new Map(messages.map((m) => [m.eventId, m])), [messages]);

  useEffect(() => {
    let cancelled = false;
    let activeClient: MatrixClient | null = null;
    initialSyncDoneRef.current = false;
    notifiedIdsRef.current.clear();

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

        const maybeNotify = (nextMessages: ChatTimelineMessage[]) => {
          if (!browserNotificationsEnabled || !initialSyncDoneRef.current) {
            for (const msg of nextMessages) notifiedIdsRef.current.add(msg.eventId);
            return;
          }
          if (typeof window === "undefined" || typeof Notification === "undefined") return;
          if (!document.hidden || Notification.permission !== "granted") return;

          const hasNewIncoming = nextMessages.some(
            (msg) => !msg.isMine && !msg.isRedacted && !notifiedIdsRef.current.has(msg.eventId),
          );
          for (const msg of nextMessages) notifiedIdsRef.current.add(msg.eventId);
          if (hasNewIncoming) {
            const payload = formatContentFreeNotification(groupName);
            new Notification(payload.title, { body: payload.body });
          }
        };

        const refreshRoom = () => {
          if (cancelled) return;
          const next = extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId);
          setMessages(next);
          setPresenceList(extractRoomPresence(client, connection.matrixRoomId, connection.matrixUserId));
          setTypingUsers(extractRoomTypingUsers(client, connection.matrixRoomId, connection.matrixUserId));
          maybeNotify(next);
          if (typeof document !== "undefined" && !document.hidden) {
            void sendLatestReadReceipt(client, connection.matrixRoomId, connection.matrixUserId);
          }
        };

        const refreshView = async () => {
          if (cancelled) return;
          refreshRoom();
          const currentHealth = await inspectCryptoHealth(client, connection.matrixRoomId);
          if (!cancelled) setHealth(currentHealth);
        };

        client.on(sdk.ClientEvent.Sync, (syncState) => {
          if (cancelled) return;
          if (syncState === sdk.SyncState.Prepared || syncState === sdk.SyncState.Syncing) {
            setPhase("ready");
            void refreshView();
            initialSyncDoneRef.current = true;
          } else if (syncState === sdk.SyncState.Error) {
            setError("Lost connection to the Matrix authorization gateway.");
          }
        });

        client.on(sdk.RoomEvent.Timeline, (_event, room) => {
          if (cancelled || room?.roomId !== connection.matrixRoomId) return;
          refreshRoom();
        });

        client.on(sdk.RoomEvent.Receipt, (_event, room) => {
          if (cancelled || room?.roomId !== connection.matrixRoomId) return;
          refreshRoom();
        });

        client.on(sdk.RoomMemberEvent.Typing, () => {
          if (cancelled) return;
          setTypingUsers(extractRoomTypingUsers(client, connection.matrixRoomId, connection.matrixUserId));
        });

        client.on(sdk.UserEvent.Presence, () => {
          if (cancelled) return;
          setPresenceList(extractRoomPresence(client, connection.matrixRoomId, connection.matrixUserId));
        });

        client.on(sdk.MatrixEventEvent.Decrypted, () => {
          if (cancelled) return;
          refreshRoom();
        });

        setPhase("syncing");
        await client.startClient({ initialSyncLimit: 50 });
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
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (activeClient && isTypingRef.current) {
        void sendTypingIndicator(activeClient, connection.matrixRoomId, false);
        isTypingRef.current = false;
      }
      clientRef.current = null;
      stopClientSafely(activeClient);
    };
  }, [connection, retryCount, groupName, browserNotificationsEnabled]);

  function handleDraftChange(value: string) {
    setDraft(value);
    const client = clientRef.current;
    if (!client || phase !== "ready") return;
    if (value.trim() && !isTypingRef.current) {
      isTypingRef.current = true;
      void sendTypingIndicator(client, connection.matrixRoomId, true);
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      if (clientRef.current && isTypingRef.current) {
        isTypingRef.current = false;
        void sendTypingIndicator(clientRef.current, connection.matrixRoomId, false);
      }
    }, 4_000);
  }

  async function handleSend(event: React.FormEvent) {
    event.preventDefault();
    const client = clientRef.current;
    if (!client || !draft.trim()) return;
    setSending(true);
    setError("");
    try {
      if (editing) {
        await editEncryptedGroupMessage(client, connection.matrixRoomId, editing.eventId, draft);
        setEditing(null);
      } else {
        await sendEncryptedGroupMessage(client, connection.matrixRoomId, draft, { replyToEventId: replyTo?.eventId ?? null });
        setReplyTo(null);
      }
      setDraft("");
      if (isTypingRef.current) {
        isTypingRef.current = false;
        void sendTypingIndicator(client, connection.matrixRoomId, false);
      }
      setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Message could not be encrypted and sent.");
    } finally {
      setSending(false);
    }
  }

  async function handleReaction(targetEventId: string, key: string) {
    const client = clientRef.current;
    if (!client) return;
    setError("");
    try {
      await sendEncryptedReaction(client, connection.matrixRoomId, targetEventId, key);
      setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Reaction could not be sent.");
    }
  }

  async function handleRedact(targetEventId: string) {
    const client = clientRef.current;
    if (!client) return;
    setError("");
    try {
      await redactGroupMessage(client, connection.matrixRoomId, targetEventId);
      setConfirmRedactId(null);
      setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Message could not be deleted.");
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
    setCrossSigningNote(result.status);
    setUiaStages(result.uiaStages ?? []);
    setHealth(await inspectCryptoHealth(client, connection.matrixRoomId));
  }

  async function handleRestoreBackup(event: React.FormEvent) {
    event.preventDefault();
    const client = clientRef.current;
    if (!client || !restoreInput.trim()) return;
    setKeyToolBusy(true);
    setError("");
    setKeyToolNotice("");
    try {
      const result = await restoreFromRecoveryKey(client, restoreInput);
      setRestoreInput("");
      setKeyToolNotice(`Restored ${result.imported} of ${result.total} session keys from encrypted key backup.`);
      setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
      setHealth(await inspectCryptoHealth(client, connection.matrixRoomId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore key backup.");
    } finally {
      setKeyToolBusy(false);
    }
  }

  async function handleExportRoomKeys() {
    const client = clientRef.current;
    if (!client) return;
    setKeyToolBusy(true);
    setError("");
    setKeyToolNotice("");
    try {
      const { json, count } = await exportGroupRoomKeys(client, connection.matrixRoomId);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `privatecircle-${connection.groupId.slice(0, 8)}-room-keys.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setKeyToolNotice(`Exported ${count} Megolm session key${count === 1 ? "" : "s"} strictly for this room. Share only with an authorized all_history member over a secure channel.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export room keys.");
    } finally {
      setKeyToolBusy(false);
    }
  }

  async function handleImportRoomKeys(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    const client = clientRef.current;
    if (!client || !file) return;
    setKeyToolBusy(true);
    setError("");
    setKeyToolNotice("");
    try {
      const rawJson = await file.text();
      const { imported } = await importGroupRoomKeys(client, rawJson, connection.matrixRoomId);
      setKeyToolNotice(`Imported ${imported} Megolm session key${imported === 1 ? "" : "s"} for this room into local device storage.`);
      setMessages(extractRoomMessages(client, connection.matrixRoomId, connection.matrixUserId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import room keys.");
    } finally {
      setKeyToolBusy(false);
    }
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

      {phase === "ready" && presenceList.length > 0 && (
        <section style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12, color: "var(--muted)" }} aria-label="Member presence">
          {presenceList.map((member) => (
            <span
              key={member.userId}
              style={{
                padding: "4px 10px",
                borderRadius: 999,
                background: member.presence === "online" ? "#e5f6ef" : "#f2f4f3",
                color: member.presence === "online" ? "#116b4b" : "#516059",
              }}
            >
              {member.displayName} · {formatPresenceLabel(member.presence)}
            </span>
          ))}
        </section>
      )}

      {phase === "ready" && (
        <section className="feature" style={{ display: "grid", gap: 10, padding: 14 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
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
            <button className="text-button" type="button" onClick={() => setShowKeyTools((v) => !v)} style={{ padding: "4px 6px", fontSize: 12 }}>
              {showKeyTools ? "Hide key recovery & history sharing" : "Key recovery & history sharing"}
            </button>
          </div>
          {crossSigningNote === "uia_required" && (
            <span style={{ fontSize: 12, color: "#65552f" }}>
              Homeserver requires interactive auth ({uiaStages.length > 0 ? uiaStages.join(", ") : "UIA"}) to reset cross-signing keys. PrivateCircle never stores or exposes Matrix account passwords in the browser.
            </span>
          )}
          {keyToolNotice && <p role="status" style={{ margin: 0, color: "#116b4b", fontSize: 12 }}>{keyToolNotice}</p>}
          {showKeyTools && (
            <div style={{ display: "grid", gap: 12, borderTop: "1px solid #e6ece8", paddingTop: 12 }}>
              <form onSubmit={handleRestoreBackup} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  value={restoreInput}
                  onChange={(e) => setRestoreInput(e.target.value)}
                  placeholder="Paste encoded recovery key to restore backup…"
                  autoComplete="off"
                  spellCheck={false}
                  style={{ flex: 1, minWidth: 220, padding: "8px 12px", border: "1px solid #d9e2db", borderRadius: 999, background: "white", fontSize: 12 }}
                />
                <button className="button secondary" type="submit" disabled={keyToolBusy || !restoreInput.trim()} style={{ padding: "8px 14px", fontSize: 12 }}>
                  Restore backup
                </button>
              </form>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
                <button className="button secondary" type="button" disabled={keyToolBusy} onClick={() => void handleExportRoomKeys()} style={{ padding: "8px 14px", fontSize: 12 }}>
                  Export this room&apos;s keys (JSON)
                </button>
                <label className="button secondary" style={{ padding: "8px 14px", fontSize: 12, cursor: "pointer" }}>
                  Import room keys (JSON)
                  <input type="file" accept="application/json,.json" hidden disabled={keyToolBusy} onChange={(e) => void handleImportRoomKeys(e)} />
                </label>
                <span style={{ color: "var(--muted)", fontSize: 11 }}>
                  Keys stay strictly on your device. Exporting allows an authorized <code>all_history</code> member to decrypt past messages covered by those sessions.
                </span>
              </div>
            </div>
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

      {phase === "ready" && (
        <div style={{ display: "grid", gap: 4 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search decrypted messages on this device…"
              aria-label="Search decrypted messages locally"
              style={{ flex: 1, padding: "8px 12px", border: "1px solid #d9e2db", borderRadius: 999, background: "white", fontSize: 13 }}
            />
            {searchQuery && (
              <button className="text-button" type="button" onClick={() => setSearchQuery("")} style={{ fontSize: 12, padding: "4px 8px" }}>
                Clear
              </button>
            )}
          </div>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>
            Searched locally in browser memory — never sent to the server.
            {searchQuery.trim() ? ` (${visibleMessages.length} match${visibleMessages.length === 1 ? "" : "es"})` : ""}
          </span>
        </div>
      )}

      <section className="feature" style={{ display: "grid", gap: 12, minHeight: 240, maxHeight: 460, overflowY: "auto" }}>
        {visibleMessages.length === 0 ? (
          <p style={{ color: "var(--muted)", fontSize: 13 }}>
            {searchQuery.trim()
              ? "No decrypted messages on this device match your search."
              : phase === "ready"
                ? "No decrypted messages yet. Send the first encrypted message below."
                : "Waiting for encrypted room sync…"}
          </p>
        ) : (
          visibleMessages.map((message) => {
            const replied = message.replyToEventId ? messageById.get(message.replyToEventId) : undefined;
            const canAct = phase === "ready" && health.roomEncrypted && !message.isRedacted && !message.decryptionError;
            return (
              <div
                key={message.eventId}
                className={message.isMine ? "bubble mine" : "bubble"}
                style={{ marginTop: 0, opacity: message.decryptionError || message.isRedacted ? 0.72 : 1 }}
              >
                <div style={{ fontSize: 10, opacity: 0.75, marginBottom: 4 }}>
                  {message.isMine ? "You" : message.sender} · {new Date(message.timestamp).toLocaleTimeString()}
                  {message.edited ? " · edited" : ""}
                  {message.isMine && message.readByCount ? ` · seen by ${message.readByCount}` : ""}
                </div>
                {replied && (
                  <div style={{ fontSize: 11, opacity: 0.8, borderLeft: "2px solid currentColor", paddingLeft: 8, marginBottom: 6 }}>
                    Replying to: {replied.body.slice(0, 80)}
                  </div>
                )}
                <div style={{ fontStyle: message.isRedacted ? "italic" : "normal" }}>{message.body}</div>
                {message.reactions && message.reactions.length > 0 && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                    {message.reactions.map((r) => (
                      <button
                        key={r.key}
                        type="button"
                        onClick={() => void handleReaction(message.eventId, r.key)}
                        style={{
                          fontSize: 11,
                          padding: "2px 8px",
                          borderRadius: 999,
                          border: "1px solid rgba(0,0,0,0.12)",
                          background: r.reactedByMe ? "rgba(17,107,75,0.15)" : "rgba(255,255,255,0.7)",
                          cursor: "pointer",
                        }}
                      >
                        {r.key} {r.count}
                      </button>
                    ))}
                  </div>
                )}
                {canAct && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 6, fontSize: 11 }}>
                    <button type="button" className="text-button" style={{ padding: 0, fontSize: 11 }} onClick={() => { setEditing(null); setReplyTo(message); }}>
                      Reply
                    </button>
                    {message.isMine && (
                      <>
                        <button
                          type="button"
                          className="text-button"
                          style={{ padding: 0, fontSize: 11 }}
                          onClick={() => {
                            setReplyTo(null);
                            setEditing(message);
                            setDraft(message.body);
                          }}
                        >
                          Edit
                        </button>
                        {confirmRedactId === message.eventId ? (
                          <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            <span>Recipients may already have copied this.</span>
                            <button type="button" className="text-button" style={{ padding: 0, fontSize: 11, color: "#9b2c2c" }} onClick={() => void handleRedact(message.eventId)}>
                              Confirm delete
                            </button>
                            <button type="button" className="text-button" style={{ padding: 0, fontSize: 11 }} onClick={() => setConfirmRedactId(null)}>
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button type="button" className="text-button" style={{ padding: 0, fontSize: 11 }} onClick={() => setConfirmRedactId(message.eventId)}>
                            Delete
                          </button>
                        )}
                      </>
                    )}
                    <span style={{ display: "inline-flex", gap: 4 }}>
                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          aria-label={`React with ${emoji}`}
                          onClick={() => void handleReaction(message.eventId, emoji)}
                          style={{ border: "none", background: "transparent", cursor: "pointer", padding: "0 2px", fontSize: 12 }}
                        >
                          {emoji}
                        </button>
                      ))}
                    </span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {typingUsers.length > 0 && (
        <div style={{ fontSize: 12, color: "var(--muted)", marginTop: -8 }}>
          {typingUsers.join(", ")} {typingUsers.length === 1 ? "is" : "are"} typing…
        </div>
      )}

      {(replyTo || editing) && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 12, background: "#eef5f1", fontSize: 12 }}>
          <span>
            {editing ? `Editing: ${editing.body.slice(0, 80)}` : `Replying to: ${replyTo?.body.slice(0, 80)}`}
          </span>
          <button
            type="button"
            className="text-button"
            style={{ padding: 0, fontSize: 12 }}
            onClick={() => {
              setEditing(null);
              setReplyTo(null);
              if (editing) setDraft("");
            }}
          >
            Cancel
          </button>
        </div>
      )}

      <form onSubmit={handleSend} style={{ display: "flex", gap: 10 }}>
        <input
          value={draft}
          onChange={(e) => handleDraftChange(e.target.value)}
          placeholder={
            !health.roomEncrypted
              ? "Waiting for encryption confirmation…"
              : editing
                ? "Update your message…"
                : replyTo
                  ? "Write an encrypted reply…"
                  : "Write an encrypted message…"
          }
          disabled={phase !== "ready" || !health.roomEncrypted || sending}
          style={{ flex: 1, padding: "12px 14px", border: "1px solid #d9e2db", borderRadius: 999, background: "white" }}
        />
        <button className="button" type="submit" disabled={phase !== "ready" || !health.roomEncrypted || sending || !draft.trim()}>
          {sending ? "Sending…" : editing ? "Save edit" : "Send"}
        </button>
      </form>
    </div>
  );
}
