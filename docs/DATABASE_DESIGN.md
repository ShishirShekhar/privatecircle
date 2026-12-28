# Database design

## Principles

- Application-owned schema is separate from Synapse's internal schema/database.
- No message plaintext, attachment content, or private encryption key is stored in application tables.
- Matrix room events and encrypted key messages live in Synapse. App DB stores IDs and authorization metadata only.
- Use UUID/ULID identifiers, UTC timestamps, explicit IANA timezone names, foreign keys, unique constraints, and soft-delete lifecycle timestamps.

## Entities

### `users`

`id PK`, `google_subject UNIQUE NOT NULL`, `email`, `email_verified`, `display_name`, `google_avatar_url`, `created_at`, `updated_at`, `deleted_at`, `status`. Store normalized email for matching but preserve provider subject as identity. Avoid saving Google access tokens unless a scoped feature requires them.

### `devices`

`id PK`, `user_id FK`, browser `cookie_hash`, `label`, `verified_at`, `verification_method`, `last_seen_at`, `revoked_at`, `created_at`. Browser device identity is independent of Matrix identities. No private keys.

### `group_member_identities`

`id PK`, `group_id FK`, `user_id FK`, `matrix_user_id UNIQUE`, `status`, `created_at`, `provisioned_at`, `revoked_at`. Unique `(group_id, user_id)`. Each active PrivateCircle membership gets one Matrix user identity for that group.

### `group_device_identities`

`id PK`, `identity_id FK`, `device_id FK`, `matrix_device_id`, nullable `encrypted_access_token`, `status`, `created_at`, `provisioned_at`, `revoked_at`. Unique `(identity_id, device_id)` and `(identity_id, matrix_device_id)`. Each row maps one browser device to a Matrix device and access token under its member's group identity. The Matrix access token is encrypted with AES-256-GCM using a 32-byte key held outside the database; the ciphertext envelope records its key version. The raw upstream token and all private keys stay off the browser.

### `groups`

`id PK`, `name`, `description`, `avatar_kind` (built-in), `owner_user_id FK`, `matrix_room_id UNIQUE`, `timezone`, `created_at`, `last_message_at`, `warning_sent_at`, `scheduled_deletion_at`, `deletion_started_at`, `deleted_at`, `restore_until`, `status`, `version`. Check IANA timezone at write. 100-member cap enforced transactionally.

### `group_memberships`

`id PK`, `group_id FK`, `user_id FK`, `role` enum (`owner`,`admin`,`member`), `status` enum, `joined_at`, `removed_at`, `history_access` enum (`from_join`,`all_history`), `history_access_changed_at`, `invited_by_user_id FK`. Unique active membership `(group_id,user_id)` using a partial unique index. Owner invariant: one active owner per group; owner is not demoted without atomic transfer.

### `group_invitations`

`id PK`, `group_id FK`, `email_normalized`, `invited_by_user_id FK`, `token_hash UNIQUE`, `history_access_choice`, `created_at`, `expires_at`, `accepted_at`, `revoked_at`, `attempt_count`. Token itself is high-entropy and only its hash is persisted. Expiry is 24h.

### `daily_group_credentials`

`id PK`, `group_id FK`, `local_date`, `timezone_snapshot`, `valid_from_utc`, `valid_until_utc`, `verifier_argon2id`, `status`, `created_at`, `retired_at`. Unique `(group_id, local_date)`. No raw password column. To ensure password uniqueness across group/date, maintain an HMAC fingerprint in a restricted unique index only if needed; fingerprint key is outside DB and the fingerprint is not returned to clients.

### `device_group_grants`

`id PK`, `device_id FK`, `group_id FK`, `credential_id FK`, `valid_from`, `valid_until`, `revoked_at`, `created_at`, `last_authorized_at`. Unique `(device_id, group_id, credential_id)`. This is the ACL input to the custom gateway. It is not sufficient until every Matrix route is proven to consult it.

### `password_attempts`

`id PK`, `group_id FK`, nullable `user_id FK`, nullable `device_id FK`, `ip_hash`, `occurred_at`, `outcome`. Store a keyed/truncated IP representation if full address is unnecessary; retention limited. Never persist submitted codes.

### `email_deliveries`

`id PK`, `kind`, `group_id FK nullable`, `recipient_user_id FK nullable`, `recipient_email_snapshot`, `dedupe_key UNIQUE`, `status`, `provider_message_id`, `attempt_count`, `next_attempt_at`, `sent_at`, `last_error_code`, `created_at`, `expires_at`. No message content. Daily code retry payload, if unavoidable, is encrypted at application level and removed after success/expiry.

### `lifecycle_jobs`

`id PK`, `group_id FK`, `kind`, `due_at_utc`, `idempotency_key UNIQUE`, `status`, `attempt_count`, `locked_at`, `completed_at`, `last_error_code`. Scheduler is durable; job state is reconcilable from group timestamps.

### `security_audit_events`

`id PK`, `actor_user_id FK nullable`, `actor_device_id FK nullable`, `group_id FK nullable`, `action`, `target_type`, `target_id`, `occurred_at`, `request_id`, `metadata_json`. Whitelist safe fields; no code, message content, tokens, or keys. Emergency transfers require immutable audit fields and operator identity.

### `notification_preferences`

`user_id FK PK`, `browser_notifications_enabled`, `updated_at`. Presence/read receipts are always enabled by product decision, so no toggle fields.

## Relationships

```mermaid
erDiagram
  USERS ||--o{ DEVICES : owns
  USERS ||--o{ GROUP_MEMBER_IDENTITIES : maps
  GROUPS ||--o{ GROUP_MEMBER_IDENTITIES : scopes
  GROUP_MEMBER_IDENTITIES ||--o{ GROUP_DEVICE_IDENTITIES : has
  DEVICES ||--o{ GROUP_DEVICE_IDENTITIES : maps
  USERS ||--o{ GROUP_MEMBERSHIPS : joins
  GROUPS ||--o{ GROUP_MEMBERSHIPS : has
  GROUPS ||--o{ GROUP_INVITATIONS : issues
  GROUPS ||--o{ DAILY_GROUP_CREDENTIALS : rotates
  DEVICES ||--o{ DEVICE_GROUP_GRANTS : receives
  GROUPS ||--o{ DEVICE_GROUP_GRANTS : authorizes
  DAILY_GROUP_CREDENTIALS ||--o{ DEVICE_GROUP_GRANTS : validates
  GROUPS ||--o{ LIFECYCLE_JOBS : schedules
  GROUPS ||--o{ EMAIL_DELIVERIES : notifies
  USERS ||--o{ SECURITY_AUDIT_EVENTS : acts
```

## Indexes and constraints

- `users(google_subject)` unique; `users(email_normalized)` index.
- `group_memberships(group_id, status, role)`; partial unique active `(group_id,user_id)`; owner consistency constraint via transaction/trigger.
- `groups(status, scheduled_deletion_at)` and `(last_message_at)` for lifecycle scans.
- `daily_group_credentials(group_id, local_date)` unique; validity window index.
- `device_group_grants(device_id, group_id, valid_until, revoked_at)` for gateway lookups.
- `password_attempts(group_id, occurred_at)`, `(ip_hash, occurred_at)`, `(device_id, occurred_at)`.
- `email_deliveries(status, next_attempt_at)`; unique idempotency key.
- Foreign keys use restrictive deletion for active ownership; hard deletion is an explicit cascading workflow, not an accidental cascade.
- Encrypt sensitive operational columns where feasible and use managed secrets for hashing/encryption keys.

## Retention and deletion

- Password attempt raw/hashed IP details: short operational window, proposed 30 days; aggregate counts may remain without personal identifiers.
- Audit events: proposed 1 year for security/ownership evidence, subject to privacy review; no content or secrets.
- Email delivery metadata: 90 days; encrypted code outbox payload removed on success or after expiry.
- Group soft-deletion interval: 14 days, restorable by owner. At day 45 access is disabled; permanent deletion at day 59.
- Database and media backups may retain records no more than 30 days after deletion starts; backup restoration must replay deletion tombstones before service resumes.
- Account deletion removes personal profile and active memberships; already-sent encrypted room events remain for the group, while sender identity may appear as a deleted/unknown member according to Matrix behavior.

## Migration strategy

- Versioned SQL migrations through the selected ORM. Migrations are additive where possible; destructive migrations require explicit review and backup/restore plan.
- Synapse schema is never modified by application migrations.
- Migration tests use disposable PostgreSQL instances. Production migration jobs run once, with idempotency guard and rollback/forward-fix instructions.
