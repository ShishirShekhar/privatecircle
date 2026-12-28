import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

type TokenEnvelope = { version: 1; keyId: string; iv: string; tag: string; ciphertext: string };

function decodeKey(encoded: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("Matrix token encryption key must be standard base64");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("Matrix token encryption key must decode to exactly 32 bytes");
  return key;
}

export function assertMatrixTokenEncryptionKey(encodedKey: string) {
  decodeKey(encodedKey);
}

export function encryptMatrixAccessToken(token: string, encodedKey: string, keyId: string) {
  if (!token) throw new Error("Matrix access token cannot be empty");
  if (!keyId || keyId.length > 32) throw new Error("Matrix token encryption key ID is invalid");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", decodeKey(encodedKey), iv);
  cipher.setAAD(Buffer.from(`1:${keyId}`, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const envelope: TokenEnvelope = {
    version: 1,
    keyId,
    iv: iv.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
  };
  return JSON.stringify(envelope);
}

export function decryptMatrixAccessToken(encoded: string, encodedKey: string, expectedKeyId: string) {
  const envelope = JSON.parse(encoded) as Partial<TokenEnvelope>;
  if (envelope.version !== 1 || envelope.keyId !== expectedKeyId || !envelope.iv || !envelope.tag || !envelope.ciphertext) {
    throw new Error("Matrix access token envelope is invalid or uses an unavailable key version");
  }
  const decipher = createDecipheriv("aes-256-gcm", decodeKey(encodedKey), Buffer.from(envelope.iv, "base64url"));
  decipher.setAAD(Buffer.from(`1:${envelope.keyId}`, "utf8"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64url")), decipher.final()]).toString("utf8");
}
