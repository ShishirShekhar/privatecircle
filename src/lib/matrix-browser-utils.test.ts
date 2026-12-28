import { describe, expect, it } from "vitest";
import { cryptoDatabasePrefixFor, formatMatrixTimelineEvent, type MinimalMatrixEventLike } from "./matrix-browser-utils";

function makeEvent(overrides: Partial<MinimalMatrixEventLike>): MinimalMatrixEventLike {
  return {
    getId: () => "$evt1",
    getType: () => "m.room.message",
    getSender: () => "@pc_abc:localhost",
    getContent: () => ({ msgtype: "m.text", body: "hello" }),
    getTs: () => 1_700_000_000_000,
    isEncrypted: () => true,
    isDecryptionFailure: () => false,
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

    expect(formatMatrixTimelineEvent(makeEvent({ isDecryptionFailure: () => true, getType: () => "m.room.encrypted" }), "@other:localhost")).toMatchObject({
      decryptionError: true,
      isEncrypted: true,
      isMine: false,
    });

    expect(formatMatrixTimelineEvent(makeEvent({ getType: () => "m.room.member" }), "@pc_abc:localhost")).toBeNull();
    expect(formatMatrixTimelineEvent(makeEvent({ getContent: () => ({}) }), "@pc_abc:localhost")).toBeNull();
  });
});
