import { describe, expect, it } from "vitest";
import {
  buildEditMessageContent,
  buildReactionContent,
  buildTextMessageContent,
  buildTimelineMessages,
  cryptoDatabasePrefixFor,
  extractUiaFlowStages,
  filterAndValidateRoomKeysJson,
  filterDecryptedMessages,
  formatContentFreeNotification,
  formatMatrixTimelineEvent,
  formatPresenceLabel,
  MAX_MESSAGE_LENGTH,
  type MinimalMatrixEventLike,
} from "./matrix-browser-utils";

function makeEvent(overrides: Partial<MinimalMatrixEventLike>): MinimalMatrixEventLike {
  return {
    getId: () => "$evt1",
    getType: () => "m.room.message",
    getSender: () => "@pc_abc:localhost",
    getContent: () => ({ msgtype: "m.text", body: "hello" }),
    getTs: () => 1_700_000_000_000,
    isEncrypted: () => true,
    isDecryptionFailure: () => false,
    isRedacted: () => false,
    ...overrides,
  };
}

describe("Matrix browser utilities", () => {
  it("isolates IndexedDB crypto store prefixes per group and device", () => {
    const a = cryptoDatabasePrefixFor("group-1", "dev-1");
    const b = cryptoDatabasePrefixFor("group-2", "dev-1");
    const c = cryptoDatabasePrefixFor("group-1", "dev-2");
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(cryptoDatabasePrefixFor("g/1:bad", "d@2!")).toBe("pc_g1bad_d2");
    expect(() => cryptoDatabasePrefixFor("///", "dev-1")).toThrow();
  });

  it("formats decrypted messages and flags decryption failures honestly", () => {
    expect(formatMatrixTimelineEvent(makeEvent({}), "@pc_abc:localhost")).toEqual({
      eventId: "$evt1",
      sender: "@pc_abc:localhost",
      body: "hello",
      timestamp: 1_700_000_000_000,
      isMine: true,
      isEncrypted: true,
      decryptionError: false,
    });

    expect(
      formatMatrixTimelineEvent(makeEvent({ isDecryptionFailure: () => true, getType: () => "m.room.encrypted" }), "@other:localhost"),
    ).toMatchObject({
      decryptionError: true,
      isEncrypted: true,
      isMine: false,
    });

    expect(formatMatrixTimelineEvent(makeEvent({ getType: () => "m.room.member" }), "@pc_abc:localhost")).toBeNull();
    expect(formatMatrixTimelineEvent(makeEvent({ getContent: () => ({}) }), "@pc_abc:localhost")).toBeNull();
    expect(formatMatrixTimelineEvent(makeEvent({ isRedacted: () => true }), "@pc_abc:localhost")).toMatchObject({
      isRedacted: true,
      body: "Message deleted",
    });
  });

  it("aggregates replies, same-sender edits only, deduplicated reactions, and read counts", () => {
    const events: MinimalMatrixEventLike[] = [
      makeEvent({ getId: () => "$m1", getTs: () => 1000, getContent: () => ({ msgtype: "m.text", body: "original" }) }),
      makeEvent({
        getId: () => "$m2",
        getSender: () => "@other:localhost",
        getTs: () => 2000,
        getContent: () => ({
          msgtype: "m.text",
          body: "replying",
          "m.relates_to": { "m.in_reply_to": { event_id: "$m1" } },
        }),
      }),
      // Valid edit by original sender
      makeEvent({
        getId: () => "$edit1",
        getTs: () => 3000,
        getContent: () => ({
          msgtype: "m.text",
          body: "* edited",
          "m.new_content": { msgtype: "m.text", body: "edited" },
          "m.relates_to": { rel_type: "m.replace", event_id: "$m1" },
        }),
      }),
      // Forged edit by another user must be ignored
      makeEvent({
        getId: () => "$edit_bad",
        getSender: () => "@attacker:localhost",
        getTs: () => 4000,
        getContent: () => ({
          msgtype: "m.text",
          body: "* pwned",
          "m.new_content": { msgtype: "m.text", body: "pwned" },
          "m.relates_to": { rel_type: "m.replace", event_id: "$m1" },
        }),
      }),
      // Duplicate reaction from same sender counts once
      makeEvent({
        getId: () => "$r1",
        getType: () => "m.reaction",
        getSender: () => "@other:localhost",
        getContent: () => ({ "m.relates_to": { rel_type: "m.annotation", event_id: "$m1", key: "👍" } }),
      }),
      makeEvent({
        getId: () => "$r2",
        getType: () => "m.reaction",
        getSender: () => "@other:localhost",
        getContent: () => ({ "m.relates_to": { rel_type: "m.annotation", event_id: "$m1", key: "👍" } }),
      }),
      makeEvent({
        getId: () => "$r3",
        getType: () => "m.reaction",
        getSender: () => "@pc_abc:localhost",
        getContent: () => ({ "m.relates_to": { rel_type: "m.annotation", event_id: "$m1", key: "👍" } }),
      }),
      // Redacted reaction must be ignored
      makeEvent({
        getId: () => "$r4",
        getType: () => "m.reaction",
        isRedacted: () => true,
        getSender: () => "@pc_abc:localhost",
        getContent: () => ({ "m.relates_to": { rel_type: "m.annotation", event_id: "$m1", key: "❤️" } }),
      }),
    ];

    const timeline = buildTimelineMessages(events, "@pc_abc:localhost", new Map([["$m1", 2]]));
    expect(timeline).toHaveLength(2);
    expect(timeline[0]).toMatchObject({
      eventId: "$m1",
      body: "edited",
      edited: true,
      readByCount: 2,
      reactions: [{ key: "👍", count: 2, reactedByMe: true }],
    });
    expect(timeline[1]).toMatchObject({
      eventId: "$m2",
      replyToEventId: "$m1",
    });
  });

  it("filters decrypted messages locally and excludes redacted or undecryptable events", () => {
    const msgs = buildTimelineMessages(
      [
        makeEvent({ getId: () => "$1", getContent: () => ({ msgtype: "m.text", body: "Secret dinner plans" }) }),
        makeEvent({ getId: () => "$2", isRedacted: () => true, getContent: () => ({ msgtype: "m.text", body: "Secret removed" }) }),
        makeEvent({ getId: () => "$3", isDecryptionFailure: () => true, getType: () => "m.room.encrypted" }),
      ],
      "@pc_abc:localhost",
    );
    expect(filterDecryptedMessages(msgs, "  DINNER ")).toHaveLength(1);
    expect(filterDecryptedMessages(msgs, "secret")).toHaveLength(1);
    expect(filterDecryptedMessages(msgs, "")).toHaveLength(3);
  });

  it("builds valid Matrix reply/edit/reaction payloads and content-free notifications", () => {
    expect(buildTextMessageContent(" hi ", "$m1")).toEqual({
      msgtype: "m.text",
      body: "hi",
      "m.relates_to": { "m.in_reply_to": { event_id: "$m1" } },
    });
    expect(buildEditMessageContent("$m1", "updated")).toMatchObject({
      body: "* updated",
      "m.new_content": { msgtype: "m.text", body: "updated" },
      "m.relates_to": { rel_type: "m.replace", event_id: "$m1" },
    });
    expect(buildReactionContent("$m1", "✅")).toEqual({
      "m.relates_to": { rel_type: "m.annotation", event_id: "$m1", key: "✅" },
    });
    expect(() => buildTextMessageContent("   ")).toThrow();
    expect(() => buildTextMessageContent("a".repeat(MAX_MESSAGE_LENGTH + 1))).toThrow();

    expect(formatContentFreeNotification("Family Circle")).toEqual({
      title: "PrivateCircle",
      body: "New activity in Family Circle",
    });
    expect(formatPresenceLabel("online")).toBe("Online");
    expect(formatPresenceLabel("unavailable")).toBe("Away");
    expect(formatPresenceLabel(undefined)).toBe("Offline");
  });

  it("validates Megolm room key exports strictly per room and extracts UIA stages", () => {
    const validKey = {
      algorithm: "m.megolm.v1.aes-sha2",
      room_id: "!roomA:localhost",
      session_id: "sess1",
      sender_key: "curve1",
      session_key: "key1",
    };
    expect(filterAndValidateRoomKeysJson(JSON.stringify([validKey]), "!roomA:localhost")).toHaveLength(1);
    expect(() => filterAndValidateRoomKeysJson(JSON.stringify([validKey]), "!roomB:localhost")).toThrow(/different room/);
    expect(() => filterAndValidateRoomKeysJson("not-json", "!roomA:localhost")).toThrow(/JSON/);
    expect(() => filterAndValidateRoomKeysJson("[]", "!roomA:localhost")).toThrow(/No session keys/);

    expect(
      extractUiaFlowStages({
        httpStatus: 401,
        data: { flows: [{ stages: ["m.login.password"] }, { stages: ["m.login.password", "m.login.email.identity"] }] },
      }),
    ).toEqual(["m.login.password", "m.login.email.identity"]);
    expect(extractUiaFlowStages(new Error("boom"))).toEqual([]);
  });
});
