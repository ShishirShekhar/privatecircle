import { describe, expect, it } from "vitest";
import { createGatewayCredential, verifyGatewayCredential } from "./gateway-credential";

describe("group/device-scoped gateway credentials", () => {
  const claims = {
    userId: "user-1",
    deviceId: "device-1",
    groupId: "group-1",
    identityId: "identity-1",
    matrixUserId: "@pc_identity:example.org",
    matrixDeviceId: "PC_DEVICE1",
    credentialId: "daily-credential-1",
  };

  it("round trips scoped claims with the gateway audience", async () => {
    const token = await createGatewayCredential(claims, "a-test-gateway-signing-secret-32-bytes-min", new Date(Date.now() + 60_000));
    await expect(verifyGatewayCredential(token, "a-test-gateway-signing-secret-32-bytes-min")).resolves.toEqual(claims);
    await expect(verifyGatewayCredential(token, "another-test-secret-with-32-characters")).resolves.toBeNull();
  });

  it("rejects credentials that have already expired", async () => {
    await expect(createGatewayCredential(claims, "a-test-gateway-signing-secret-32-bytes-min", new Date(Date.now() - 60_000))).rejects.toThrow();
  });
});
