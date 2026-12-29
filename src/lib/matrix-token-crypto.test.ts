import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptMatrixAccessToken, encryptMatrixAccessToken } from "./matrix-token-crypto";

describe("Matrix access token encryption", () => {
  const key = randomBytes(32).toString("base64");

  it("round trips tokens with a versioned authenticated envelope", () => {
    const encrypted = encryptMatrixAccessToken("sensitive-upstream-token", key, "v1");
    expect(encrypted).not.toContain("sensitive-upstream-token");
    expect(JSON.parse(encrypted)).toMatchObject({ version: 1, keyId: "v1" });
    expect(decryptMatrixAccessToken(encrypted, key, "v1")).toBe("sensitive-upstream-token");
  });

  it("rejects tampered ciphertext and unavailable key versions", () => {
    const encrypted = encryptMatrixAccessToken("token", key, "v1");
    const envelope = JSON.parse(encrypted) as { ciphertext: string; keyId: string };
    const bytes = Buffer.from(envelope.ciphertext, "base64url");
    bytes[0] ^= 0xff;
    const alteredCiphertext = { ...envelope, ciphertext: bytes.toString("base64url") };
    const alteredKeyId = { ...envelope, keyId: "v1-altered" };
    expect(() => decryptMatrixAccessToken(JSON.stringify(alteredCiphertext), key, "v1")).toThrow();
    expect(() => decryptMatrixAccessToken(JSON.stringify(alteredKeyId), key, "v1-altered")).toThrow();
    expect(() => decryptMatrixAccessToken(encrypted, key, "v2")).toThrow();
  });

  it("requires a 32-byte key and non-empty token", () => {
    expect(() => encryptMatrixAccessToken("token", Buffer.from("short").toString("base64"), "v1")).toThrow();
    expect(() => encryptMatrixAccessToken("", key, "v1")).toThrow();
  });
});
