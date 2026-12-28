import { randomBytes } from "node:crypto";

export type SynapseAdminConfig = {
  baseUrl: string;
  serverName: string;
  adminToken: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export type MatrixDeviceSession = {
  matrixUserId: string;
  matrixDeviceId: string;
  accessToken: string;
};

export class SynapseRequestError extends Error {
  readonly status: number;
  readonly errcode: string | null;
  readonly retryAfterMs: number | null;

  constructor(operation: string, status: number, errcode: string | null, retryAfterMs: number | null = null) {
    super(`Synapse ${operation} failed (status ${status}${errcode ? `, ${errcode}` : ""})`);
    this.name = "SynapseRequestError";
    this.status = status;
    this.errcode = errcode;
    this.retryAfterMs = retryAfterMs;
  }
}

const LOCALPART_RE = /^pc_[a-f0-9]{24}$/;
const DEVICE_ID_RE = /^[A-Za-z0-9._-]{4,64}$/;
const SERVER_NAME_RE = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;

/** Generates an opaque, PII-free Matrix user ID scoped to one group membership. */
export function buildMatrixUserId(serverName: string): string {
  const trimmed = serverName.trim();
  if (!SERVER_NAME_RE.test(trimmed)) {
    throw new Error("Synapse server name is invalid.");
  }
  return `@pc_${randomBytes(12).toString("hex")}:${trimmed}`;
}

/** Validates that a Matrix user ID uses the opaque PrivateCircle localpart format. */
export function isOpaqueMatrixUserId(matrixUserId: string): boolean {
  if (!matrixUserId.startsWith("@")) return false;
  const separator = matrixUserId.indexOf(":");
  if (separator < 2) return false;
  const localpart = matrixUserId.slice(1, separator);
  return LOCALPART_RE.test(localpart);
}

/** Normalizes and validates a Matrix device ID for one browser device. */
export function normalizeMatrixDeviceId(deviceId: string): string {
  const trimmed = deviceId.trim();
  if (!DEVICE_ID_RE.test(trimmed)) {
    throw new Error("Matrix device ID format is invalid.");
  }
  return trimmed;
}

function normalizeBaseUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("SYNAPSE_INTERNAL_URL must use http or https.");
  }
  return url;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export class SynapseAdminClient {
  private readonly baseUrl: URL;
  private readonly serverName: string;
  private readonly adminToken: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(config: SynapseAdminConfig) {
    if (!config.adminToken) throw new Error("SYNAPSE_ADMIN_TOKEN is required.");
    if (!config.serverName.trim()) throw new Error("SYNAPSE_SERVER_NAME is required.");
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.serverName = config.serverName.trim();
    this.adminToken = config.adminToken;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 15_000;
  }

  get configuredServerName(): string {
    return this.serverName;
  }

  private async requestJson(
    operation: string,
    path: string,
    options: { method: "GET" | "POST" | "PUT" | "DELETE"; bearerToken?: string; body?: unknown; allowStatuses?: number[] },
  ): Promise<{ status: number; data: unknown }> {
    const url = new URL(path, this.baseUrl);
    const headers = new Headers({
      accept: "application/json",
    });
    if (options.bearerToken) headers.set("authorization", `Bearer ${options.bearerToken}`);
    const hasBody = options.body !== undefined && options.method !== "GET" && options.method !== "DELETE";
    if (hasBody) headers.set("content-type", "application/json");

    const response = await this.fetchImpl(url, {
      method: options.method,
      headers,
      body: hasBody ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
      redirect: "manual",
    });

    if (response.status >= 300 && response.status < 400) {
      throw new SynapseRequestError(operation, response.status, "REDIRECT_DENIED");
    }

    let data: unknown = null;
    try {
      const text = await response.text();
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (response.ok || options.allowStatuses?.includes(response.status)) {
      return { status: response.status, data };
    }

    const errcode = isRecord(data) && typeof data.errcode === "string" ? data.errcode : null;
    const retryAfterMs = isRecord(data) && typeof data.retry_after_ms === "number" ? data.retry_after_ms : null;
    throw new SynapseRequestError(operation, response.status, errcode, retryAfterMs);
  }

  /** Idempotently ensures a non-admin, non-deactivated Matrix user exists with no email/threepids. */
  async ensureMatrixUser(input: { matrixUserId: string; displayName?: string }): Promise<void> {
    if (!isOpaqueMatrixUserId(input.matrixUserId)) {
      throw new Error("Refusing to provision non-opaque Matrix user ID.");
    }
    const encoded = encodeURIComponent(input.matrixUserId);
    const payload: Record<string, unknown> = {
      admin: false,
      deactivated: false,
    };
    if (input.displayName) payload.displayname = input.displayName.slice(0, 64);

    await this.requestJson("ensure_user", `/_synapse/admin/v2/users/${encoded}`, {
      method: "PUT",
      bearerToken: this.adminToken,
      body: payload,
    });
  }

  /**
   * Provisions a distinct Matrix device and access token for one browser device.
   * Uses a fresh ephemeral CSPRNG password with logout_devices=false and never persists or logs it.
   */
  async createMatrixDeviceSession(input: {
    matrixUserId: string;
    matrixDeviceId: string;
    deviceDisplayName?: string;
  }): Promise<MatrixDeviceSession> {
    if (!isOpaqueMatrixUserId(input.matrixUserId)) {
      throw new Error("Refusing to login non-opaque Matrix user ID.");
    }
    const matrixDeviceId = normalizeMatrixDeviceId(input.matrixDeviceId);
    const encodedUser = encodeURIComponent(input.matrixUserId);
    const ephemeralPassword = randomBytes(48).toString("base64url");

    await this.requestJson("reset_ephemeral_password", `/_synapse/admin/v1/reset_password/${encodedUser}`, {
      method: "POST",
      bearerToken: this.adminToken,
      body: {
        new_password: ephemeralPassword,
        logout_devices: false,
      },
    });

    const loginBody: Record<string, unknown> = {
      type: "m.login.password",
      identifier: { type: "m.id.user", user: input.matrixUserId },
      password: ephemeralPassword,
      device_id: matrixDeviceId,
    };
    if (input.deviceDisplayName) {
      loginBody.initial_device_display_name = input.deviceDisplayName.slice(0, 64);
    }

    const { data } = await this.requestJson("device_login", "/_matrix/client/v3/login", {
      method: "POST",
      body: loginBody,
    });

    if (
      !isRecord(data) ||
      data.user_id !== input.matrixUserId ||
      data.device_id !== matrixDeviceId ||
      typeof data.access_token !== "string" ||
      !data.access_token
    ) {
      throw new Error("Synapse device login returned an unexpected identity or missing token.");
    }

    return {
      matrixUserId: data.user_id,
      matrixDeviceId: data.device_id,
      accessToken: data.access_token,
    };
  }

  /**
   * Creates a private, invite-only Megolm-encrypted room using the owner's Matrix token.
   * No server admin/bot account is joined to the room.
   */
  async createEncryptedGroupRoom(input: { accessToken: string; name?: string }): Promise<{ roomId: string }> {
    if (!input.accessToken) throw new Error("Creator access token is required to create an encrypted room.");

    const body: Record<string, unknown> = {
      visibility: "private",
      preset: "private_chat",
      is_direct: false,
      initial_state: [
        { type: "m.room.encryption", state_key: "", content: { algorithm: "m.megolm.v1.aes-sha2" } },
        { type: "m.room.history_visibility", state_key: "", content: { history_visibility: "joined" } },
        { type: "m.room.join_rules", state_key: "", content: { join_rule: "invite" } },
        { type: "m.room.guest_access", state_key: "", content: { guest_access: "forbidden" } },
      ],
    };
    if (input.name) body.name = input.name.slice(0, 80);

    const { data } = await this.requestJson("create_encrypted_room", "/_matrix/client/v3/createRoom", {
      method: "POST",
      bearerToken: input.accessToken,
      body,
    });

    if (!isRecord(data) || typeof data.room_id !== "string" || !data.room_id.startsWith("!")) {
      throw new Error("Synapse room creation returned an invalid room ID.");
    }

    return { roomId: data.room_id };
  }

  /** Invites and joins a member's group Matrix identity without joining an admin account to the room. */
  async inviteAndJoinRoom(input: {
    inviterAccessToken: string;
    inviteeAccessToken: string;
    roomId: string;
    inviteeMatrixUserId: string;
  }): Promise<void> {
    if (!input.roomId.startsWith("!")) throw new Error("Matrix room ID is invalid.");
    if (!isOpaqueMatrixUserId(input.inviteeMatrixUserId)) {
      throw new Error("Refusing to invite non-opaque Matrix user ID.");
    }
    const encodedRoom = encodeURIComponent(input.roomId);

    await this.requestJson("invite_member", `/_matrix/client/v3/rooms/${encodedRoom}/invite`, {
      method: "POST",
      bearerToken: input.inviterAccessToken,
      body: { user_id: input.inviteeMatrixUserId },
    });

    await this.requestJson("join_member", `/_matrix/client/v3/rooms/${encodedRoom}/join`, {
      method: "POST",
      bearerToken: input.inviteeAccessToken,
      body: {},
    });
  }

  /** Kicks a removed member from the group's Matrix room without joining an admin account. */
  async kickFromRoom(input: {
    kickerAccessToken: string;
    roomId: string;
    targetMatrixUserId: string;
    reason?: string;
  }): Promise<void> {
    if (!input.roomId.startsWith("!")) throw new Error("Matrix room ID is invalid.");
    if (!isOpaqueMatrixUserId(input.targetMatrixUserId)) {
      throw new Error("Refusing to kick non-opaque Matrix user ID.");
    }
    const encodedRoom = encodeURIComponent(input.roomId);
    await this.requestJson("kick_member", `/_matrix/client/v3/rooms/${encodedRoom}/kick`, {
      method: "POST",
      bearerToken: input.kickerAccessToken,
      body: {
        user_id: input.targetMatrixUserId,
        ...(input.reason ? { reason: input.reason.slice(0, 120) } : {}),
      },
      allowStatuses: [403, 404],
    });
  }

  /** Deletes one Matrix device (and revokes its access token). Idempotent on 404. */
  async deleteMatrixDevice(input: { matrixUserId: string; matrixDeviceId: string }): Promise<void> {
    const encodedUser = encodeURIComponent(input.matrixUserId);
    const encodedDevice = encodeURIComponent(normalizeMatrixDeviceId(input.matrixDeviceId));
    await this.requestJson("delete_device", `/_synapse/admin/v2/users/${encodedUser}/devices/${encodedDevice}`, {
      method: "DELETE",
      bearerToken: this.adminToken,
      allowStatuses: [404],
    });
  }

  /** Deletes all devices and deactivates a Matrix user identity (used for removal/cleanup). */
  async deactivateMatrixUser(matrixUserId: string): Promise<void> {
    if (!isOpaqueMatrixUserId(matrixUserId)) {
      throw new Error("Refusing to deactivate non-opaque Matrix user ID.");
    }
    const encodedUser = encodeURIComponent(matrixUserId);
    await this.requestJson("deactivate_user", `/_synapse/admin/v1/deactivate/${encodedUser}`, {
      method: "POST",
      bearerToken: this.adminToken,
      body: { erase: false },
      allowStatuses: [404],
    });
  }
}
