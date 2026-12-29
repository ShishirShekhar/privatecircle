export type ChatReactionSummary = {
  key: string;
  count: number;
  reactedByMe: boolean;
};

export type ChatTimelineMessage = {
  eventId: string;
  sender: string;
  body: string;
  timestamp: number;
  isMine: boolean;
  isEncrypted: boolean;
  decryptionError: boolean;
  isRedacted?: boolean;
  edited?: boolean;
  replyToEventId?: string | null;
  reactions?: ChatReactionSummary[];
  readByCount?: number;
};

const SAFE_SEGMENT_RE = /[^a-zA-Z0-9_-]/g;
export const MAX_MESSAGE_LENGTH = 16_000;
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "👀", "✅"] as const;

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
  isRedacted?(): boolean;
};

function readRelation(content: Record<string, unknown>): Record<string, unknown> | null {
  const rel = content["m.relates_to"];
  return rel && typeof rel === "object" && !Array.isArray(rel) ? (rel as Record<string, unknown>) : null;
}

/** Maps a single Matrix timeline event into a display-safe message record, skipping non-message events. */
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

  if (event.isRedacted?.()) {
    return {
      eventId,
      sender,
      body: "Message deleted",
      timestamp: event.getTs(),
      isMine: sender === currentUserId,
      isEncrypted: encrypted,
      decryptionError: false,
      isRedacted: true,
    };
  }

  const content = event.getContent();
  const body = typeof content.body === "string" ? content.body : "";
  if (!body) return null;

  const rel = readRelation(content);
  const replyObj = rel?.["m.in_reply_to"];
  const replyToEventId =
    replyObj && typeof replyObj === "object" && typeof (replyObj as { event_id?: unknown }).event_id === "string"
      ? (replyObj as { event_id: string }).event_id
      : null;

  return {
    eventId,
    sender,
    body,
    timestamp: event.getTs(),
    isMine: sender === currentUserId,
    isEncrypted: encrypted,
    decryptionError: false,
    ...(replyToEventId ? { replyToEventId } : {}),
  };
}

/**
 * Aggregates raw Matrix timeline events into display messages with:
 * - Same-sender `m.replace` edits applied in timestamp order
 * - Deduplicated `m.reaction` (`m.annotation`) counts
 * - Redacted message placeholders
 * - Optional read-receipt counts per event
 */
export function buildTimelineMessages(
  events: MinimalMatrixEventLike[],
  currentUserId: string,
  readCounts?: ReadonlyMap<string, number>,
): ChatTimelineMessage[] {
  const byId = new Map<string, ChatTimelineMessage>();
  const edits: Array<{ targetId: string; sender: string; body: string; ts: number }> = [];
  const reactions = new Map<string, Map<string, Set<string>>>();

  for (const event of events) {
    const type = event.getType();
    const sender = event.getSender();
    const content = event.getContent();
    const redacted = event.isRedacted?.() ?? false;

    if (type === "m.reaction" && !redacted && sender) {
      const rel = readRelation(content);
      if (rel?.rel_type === "m.annotation" && typeof rel.event_id === "string" && typeof rel.key === "string" && rel.key.trim()) {
        let targetMap = reactions.get(rel.event_id);
        if (!targetMap) {
          targetMap = new Map();
          reactions.set(rel.event_id, targetMap);
        }
        let senders = targetMap.get(rel.key);
        if (!senders) {
          senders = new Set();
          targetMap.set(rel.key, senders);
        }
        senders.add(sender);
      }
      continue;
    }

    if (type === "m.room.message" && !redacted && !event.isDecryptionFailure() && sender) {
      const rel = readRelation(content);
      if (rel?.rel_type === "m.replace" && typeof rel.event_id === "string") {
        const newContent = content["m.new_content"];
        const candidateBody =
          newContent && typeof newContent === "object" && typeof (newContent as { body?: unknown }).body === "string"
            ? (newContent as { body: string }).body
            : typeof content.body === "string"
              ? content.body.replace(/^\* /, "")
              : "";
        if (candidateBody) {
          edits.push({ targetId: rel.event_id, sender, body: candidateBody, ts: event.getTs() });
        }
        continue;
      }
    }

    const mapped = formatMatrixTimelineEvent(event, currentUserId);
    if (mapped) {
      byId.set(mapped.eventId, mapped);
    }
  }

  // Only allow the original sender to edit their own message, newest timestamp wins.
  edits.sort((a, b) => a.ts - b.ts);
  for (const edit of edits) {
    const target = byId.get(edit.targetId);
    if (!target || target.isRedacted || target.decryptionError || target.sender !== edit.sender) continue;
    target.body = edit.body;
    target.edited = true;
  }

  const result: ChatTimelineMessage[] = [];
  for (const msg of byId.values()) {
    const reactionMap = reactions.get(msg.eventId);
    if (reactionMap && reactionMap.size > 0 && !msg.isRedacted) {
      msg.reactions = Array.from(reactionMap.entries()).map(([key, senders]) => ({
        key,
        count: senders.size,
        reactedByMe: senders.has(currentUserId),
      }));
    }
    const readCount = readCounts?.get(msg.eventId);
    if (typeof readCount === "number" && readCount > 0) {
      msg.readByCount = readCount;
    }
    result.push(msg);
  }

  return result.sort((a, b) => a.timestamp - b.timestamp);
}

/** Local-only case-insensitive search strictly over decrypted messages in browser memory. */
export function filterDecryptedMessages(messages: ChatTimelineMessage[], query: string): ChatTimelineMessage[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return messages;
  return messages.filter(
    (msg) =>
      !msg.isRedacted &&
      !msg.decryptionError &&
      (msg.body.toLowerCase().includes(needle) || msg.sender.toLowerCase().includes(needle)),
  );
}

/** Content-free notification payload — never includes plaintext, sender, or message IDs. */
export function formatContentFreeNotification(groupName: string): { title: string; body: string } {
  const cleaned = groupName.trim().slice(0, 80) || "your circle";
  return {
    title: "PrivateCircle",
    body: `New activity in ${cleaned}`,
  };
}

export function validateMessageBody(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) throw new Error("Message cannot be empty.");
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message exceeds the ${MAX_MESSAGE_LENGTH.toLocaleString()}-character limit.`);
  }
  return trimmed;
}

export function buildTextMessageContent(body: string, replyToEventId?: string | null): Record<string, unknown> {
  const validated = validateMessageBody(body);
  const content: Record<string, unknown> = {
    msgtype: "m.text",
    body: validated,
  };
  if (replyToEventId) {
    content["m.relates_to"] = {
      "m.in_reply_to": { event_id: replyToEventId },
    };
  }
  return content;
}

export function buildEditMessageContent(targetEventId: string, newBody: string): Record<string, unknown> {
  const validated = validateMessageBody(newBody);
  return {
    msgtype: "m.text",
    body: `* ${validated}`,
    "m.new_content": {
      msgtype: "m.text",
      body: validated,
    },
    "m.relates_to": {
      rel_type: "m.replace",
      event_id: targetEventId,
    },
  };
}

export function buildReactionContent(targetEventId: string, key: string): Record<string, unknown> {
  const trimmed = key.trim();
  if (!targetEventId || !trimmed) throw new Error("Reaction target and key are required.");
  return {
    "m.relates_to": {
      rel_type: "m.annotation",
      event_id: targetEventId,
      key: trimmed,
    },
  };
}

export function formatPresenceLabel(presence: string | undefined): string {
  switch (presence) {
    case "online":
      return "Online";
    case "unavailable":
      return "Away";
    default:
      return "Offline";
  }
}

export type MinimalRoomKeyExport = {
  algorithm: string;
  room_id: string;
  session_id: string;
  sender_key: string;
  session_key: string;
  forwarding_curve25519_key_chain: string[];
  sender_claimed_keys: Record<string, string>;
};

/**
 * Validates a Matrix Megolm room-key JSON export and scopes it strictly to one room ID
 * so keys from another group can never be accidentally imported across groups.
 */
export function filterAndValidateRoomKeysJson(rawJson: string, expectedRoomId: string): MinimalRoomKeyExport[] {
  if (!expectedRoomId) throw new Error("Target room ID is required.");
  if (!rawJson.trim()) throw new Error("Key export file is empty.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Key export file is not valid JSON.");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Key export must be a JSON array of Megolm session keys.");
  }

  const matched: MinimalRoomKeyExport[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Key export contains an invalid session entry.");
    }
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.algorithm !== "string" ||
      typeof rec.room_id !== "string" ||
      typeof rec.session_id !== "string" ||
      typeof rec.sender_key !== "string" ||
      typeof rec.session_key !== "string"
    ) {
      throw new Error("Key export entry is missing required Megolm fields.");
    }
    if (rec.room_id !== expectedRoomId) {
      throw new Error("Key export contains keys for a different room and was rejected.");
    }
    matched.push({
      algorithm: rec.algorithm,
      room_id: rec.room_id,
      session_id: rec.session_id,
      sender_key: rec.sender_key,
      session_key: rec.session_key,
      forwarding_curve25519_key_chain: Array.isArray(rec.forwarding_curve25519_key_chain)
        ? rec.forwarding_curve25519_key_chain.filter((k): k is string => typeof k === "string")
        : [],
      sender_claimed_keys:
        rec.sender_claimed_keys && typeof rec.sender_claimed_keys === "object" && !Array.isArray(rec.sender_claimed_keys)
          ? (rec.sender_claimed_keys as Record<string, string>)
          : {},
    });
  }

  if (matched.length === 0) {
    throw new Error("No session keys found for this group room.");
  }
  return matched;
}

/** Extracts unique UIA stage names returned in a Matrix 401 response payload, if present. */
export function extractUiaFlowStages(error: unknown): string[] {
  const data = (error as { data?: { flows?: unknown } } | null)?.data;
  if (!data || !Array.isArray(data.flows)) return [];
  const stages = new Set<string>();
  for (const flow of data.flows) {
    const flowStages = (flow as { stages?: unknown } | null)?.stages;
    if (Array.isArray(flowStages)) {
      for (const stage of flowStages) {
        if (typeof stage === "string" && stage.trim()) stages.add(stage);
      }
    }
  }
  return Array.from(stages);
}
