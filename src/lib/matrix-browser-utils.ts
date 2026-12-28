export type ChatTimelineMessage = {
  eventId: string;
  sender: string;
  body: string;
  timestamp: number;
  isMine: boolean;
  isEncrypted: boolean;
  decryptionError: boolean;
};

const SAFE_SEGMENT_RE = /[^a-zA-Z0-9_-]/g;

/**
 * Generates an isolated IndexedDB crypto database prefix scoped strictly to one
 * PrivateCircle (group, browser device) pair so crypto stores never collide across groups.
 */
export function cryptoDatabasePrefixFor(groupId: string, deviceId: string): string {
  const safeGroup = groupId.replace(SAFE_SEGMENT_RE, "").slice(0, 36);
  const safeDevice = deviceId.replace(SAFE_SEGMENT_RE, "").slice(0, 36);
  if (!safeGroup || !safeDevice) {
    throw new Error("Group ID and device ID are required to isolate the crypto store.");
  }
  return `pc_${safeGroup}_${safeDevice}`;
}

export type MinimalMatrixEventLike = {
  getId(): string | undefined;
  getType(): string;
  getSender(): string | undefined;
  getContent(): Record<string, unknown>;
  getTs(): number;
  isEncrypted(): boolean;
  isDecryptionFailure(): boolean;
};

/** Maps a Matrix timeline event into a display-safe message record, skipping non-message events. */
export function formatMatrixTimelineEvent(event: MinimalMatrixEventLike, currentUserId: string): ChatTimelineMessage | null {
  const eventId = event.getId();
  const sender = event.getSender();
  if (!eventId || !sender) return null;

  const type = event.getType();
  const encrypted = event.isEncrypted();
  const decryptionError = event.isDecryptionFailure();

  if (decryptionError) {
    return {
      eventId,
      sender,
      body: "Unable to decrypt this message on this device yet.",
      timestamp: event.getTs(),
      isMine: sender === currentUserId,
      isEncrypted: true,
      decryptionError: true,
    };
  }

  if (type !== "m.room.message") return null;
  const content = event.getContent();
  const body = typeof content.body === "string" ? content.body : "";
  if (!body) return null;

  return {
    eventId,
    sender,
    body,
    timestamp: event.getTs(),
    isMine: sender === currentUserId,
    isEncrypted: encrypted,
    decryptionError: false,
  };
}
