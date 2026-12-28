import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

const issuer = "privatecircle";
const audience = "privatecircle-matrix-gateway";

export type GatewayCredentialClaims = {
  userId: string;
  deviceId: string;
  groupId: string;
  identityId: string;
  matrixUserId: string;
  matrixDeviceId: string;
  credentialId: string;
};

export async function createGatewayCredential(claims: GatewayCredentialClaims, secret: string, expiresAt: Date) {
  if (secret.length < 32) throw new Error("Gateway signing secret must contain at least 32 characters");
  const expires = Math.floor(expiresAt.getTime() / 1000);
  if (expires <= Math.floor(Date.now() / 1000)) throw new Error("Gateway credential expiry must be in the future");
  return new SignJWT({
    device_id: claims.deviceId,
    group_id: claims.groupId,
    identity_id: claims.identityId,
    matrix_user_id: claims.matrixUserId,
    matrix_device_id: claims.matrixDeviceId,
    credential_id: claims.credentialId,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.userId)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expires)
    .setJti(randomUUID())
    .sign(new TextEncoder().encode(secret));
}

export async function verifyGatewayCredential(token: string, secret: string): Promise<GatewayCredentialClaims | null> {
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { issuer, audience, algorithms: ["HS256"] });
    const { sub, device_id, group_id, identity_id, matrix_user_id, matrix_device_id, credential_id } = payload;
    if ([sub, device_id, group_id, identity_id, matrix_user_id, matrix_device_id, credential_id].some((value) => typeof value !== "string" || !value)) return null;
    return {
      userId: sub as string,
      deviceId: device_id as string,
      groupId: group_id as string,
      identityId: identity_id as string,
      matrixUserId: matrix_user_id as string,
      matrixDeviceId: matrix_device_id as string,
      credentialId: credential_id as string,
    };
  } catch {
    return null;
  }
}
