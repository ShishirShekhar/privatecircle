import { boolean, index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const userStatus = pgEnum("user_status", ["active", "deletion_pending", "deleted"]);
export const memberRole = pgEnum("member_role", ["owner", "admin", "member"]);
export const memberStatus = pgEnum("member_status", ["active", "removed", "banned"]);
export const historyAccess = pgEnum("history_access", ["from_join", "all_history"]);
export const groupStatus = pgEnum("group_status", ["active", "deletion_pending", "deleted"]);
export const deliveryStatus = pgEnum("delivery_status", ["pending", "sending", "sent", "failed", "expired"]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  googleSubject: text("google_subject").notNull().unique(),
  email: text("email").notNull(),
  emailNormalized: text("email_normalized").notNull(),
  emailVerified: boolean("email_verified").notNull(),
  displayName: text("display_name").notNull(),
  googleAvatarUrl: text("google_avatar_url"),
  status: userStatus("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (table) => [uniqueIndex("users_email_normalized_uq").on(table.emailNormalized)]);

export const devices = pgTable("devices", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  matrixDeviceId: text("matrix_device_id").notNull(),
  label: text("label").notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  verificationMethod: text("verification_method"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("devices_user_matrix_uq").on(table.userId, table.matrixDeviceId)]);

export const groups = pgTable("groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  avatarKind: text("avatar_kind").notNull().default("leaf"),
  ownerUserId: uuid("owner_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  matrixRoomId: text("matrix_room_id").unique(),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  status: groupStatus("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  warningSentAt: timestamp("warning_sent_at", { withTimezone: true }),
  scheduledDeletionAt: timestamp("scheduled_deletion_at", { withTimezone: true }),
  deletionStartedAt: timestamp("deletion_started_at", { withTimezone: true }),
  restoreUntil: timestamp("restore_until", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (table) => [index("groups_lifecycle_idx").on(table.status, table.scheduledDeletionAt)]);

export const groupMemberships = pgTable("group_memberships", {
  id: uuid("id").defaultRandom().primaryKey(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: memberRole("role").notNull().default("member"),
  status: memberStatus("status").notNull().default("active"),
  historyAccess: historyAccess("history_access").notNull(),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  invitedByUserId: uuid("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
}, (table) => [uniqueIndex("group_memberships_group_user_uq").on(table.groupId, table.userId), index("group_memberships_user_status_idx").on(table.userId, table.status)]);

export const dailyCredentials = pgTable("daily_group_credentials", {
  id: uuid("id").defaultRandom().primaryKey(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  localDate: text("local_date").notNull(),
  timezoneSnapshot: text("timezone_snapshot").notNull(),
  validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
  verifier: text("verifier").notNull(),
  status: text("status").notNull().default("scheduled"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("daily_credentials_group_date_uq").on(table.groupId, table.localDate)]);

export const deviceGroupGrants = pgTable("device_group_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  deviceId: uuid("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  credentialId: uuid("credential_id").notNull().references(() => dailyCredentials.id, { onDelete: "cascade" }),
  validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (table) => [uniqueIndex("device_group_grant_uq").on(table.deviceId, table.groupId, table.credentialId), index("device_group_grants_lookup_idx").on(table.deviceId, table.groupId, table.validUntil)]);

export const invitations = pgTable("group_invitations", {
  id: uuid("id").defaultRandom().primaryKey(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  emailNormalized: text("email_normalized").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  historyAccess: historyAccess("history_access").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const auditEvents = pgTable("security_audit_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  groupId: uuid("group_id").references(() => groups.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id"),
  requestId: text("request_id").notNull(),
  safeMetadata: jsonb("safe_metadata").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("audit_events_occurred_idx").on(table.occurredAt)]);
