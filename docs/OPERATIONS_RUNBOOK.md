# Operations Runbook

Last updated: 2026-12-29

This runbook documents the operational policies and pre-beta procedures required by `docs/REQUIREMENTS_DECISIONS.md` and `docs/TESTING_STRATEGY.md`.

## 1. Emergency ownership transfer (operator workflow)

Normal ownership transfer is performed exclusively by the current group owner via `/groups/[groupId]/settings` (`POST /api/v1/groups/[groupId]/ownership-transfer`).

An emergency operator transfer is a privileged exception used **only** when the current owner account is permanently inaccessible (e.g., deleted/locked Google account or incapacitation):

1. **Evidence intake:** Require a written request from an active admin or member naming the group ID and proposed successor user ID.
2. **Owner unreachability check:** Verify at least 14 days of unanswered outreach to the owner's registered email address (or verifiable Google account termination notice).
3. **Group consensus:** Obtain written confirmation from at least two other active admins (or a majority of active members if fewer than two admins exist).
4. **Dual review:** A platform operator and a second security reviewer must approve the evidence packet before executing any database update.
5. **Execution & audit:** Perform the transfer inside a single transaction updating `groups.owner_user_id`, demoting the prior owner to `admin` (or preserving `removed` status), promoting the successor to `owner`, and inserting an `audit_events` row (`action = "ownership_transferred_emergency"`) with ticket reference metadata only — **never** message plaintext, tokens, or daily codes.
6. **Post-transfer notification:** Notify all active members and the old owner address (if deliverable) that group ownership changed.

## 2. Group timezone-change boundary policy

Each group stores an IANA timezone (default `Asia/Kolkata`) that determines local midnight expiry for daily group codes.

- **Current credential protection:** Changing a group's timezone must **never** retroactively invalidate or extend the currently active `daily_credentials` row.
- **Effective time:** A timezone change takes effect at the **next local-day boundary** after the current active credential's `valid_until` expires.
- **Auditability:** Record the previous and new timezone IDs in `audit_events` (`group_updated`).
- **DST safety:** Use IANA timezone calculations (Temporal / `Intl.DateTimeFormat`) rather than fixed UTC offsets.

## 3. Backup, restore drill, and 30-day deletion tombstones

Keep the app database (`app-db`) and Synapse database (`synapse-db`) backed up separately with encryption at rest:

```bash
# Backup (local / self-hosted example — store encrypted outside the container host)
docker compose exec -T app-db pg_dump -U privatecircle privatecircle | gzip > app-db-$(date +%F).sql.gz
docker compose exec -T synapse-db pg_dump -U synapse synapse | gzip > synapse-db-$(date +%F).sql.gz

# Restore drill into disposable verification databases
gunzip -c app-db-YYYY-MM-DD.sql.gz | docker compose exec -T app-db psql -U privatecircle -d privatecircle_restore_check
gunzip -c synapse-db-YYYY-MM-DD.sql.gz | docker compose exec -T synapse-db psql -U synapse -d synapse_restore_check
```

Retention requirements:
- Inactivity warning at day **30** (`warning_sent_at`).
- Access lock and soft-delete window at day **45** (`status = 'deletion_pending'`, `restore_until = +14 days`).
- Permanent deletion at day **59** (or 14 days after manual owner deletion).
- Expire backup archives containing deleted ciphertext/metadata within **30 days after deletion starts**.
- Previously decrypted copies stored on member devices cannot be remotely erased.

## 4. Free-tier beta hosting evaluation & disclosures

PrivateCircle targets **$0/month free tiers** for early beta only. Before selecting a host or inviting external beta users, verify and disclose:

| Requirement | Minimum check |
|---|---|
| Persistent storage | PostgreSQL volumes for both `app-db` and `synapse-db` survive restarts/redeploys |
| Always-on gateway & Synapse | No aggressive cold-sleep breaking Matrix `/sync` long-polling or worker sweeps |
| Network isolation | Synapse and both DBs run on private internal networks with zero public DB/Synapse ports (verify using `compose.isolated.yaml`) |
| Email quota | Resend free tier daily/monthly limits cover active groups' daily code emails + retries |
| Data residency & ToS | Confirm provider terms permit encrypted chat relay and match target user region |
| Honest SLA disclosure | Inform beta users that free tiers provide **no uptime SLA**, may suspend/expire, and are unsuitable for life-safety or mission-critical records |

> Do not deploy to public infrastructure or incur paid expenses without explicit authorization from the project owner.

## 5. Pre-public-beta external security review scope

Before opening PrivateCircle beyond trusted local/internal testing, engage an independent security reviewer to audit:

1. **Custom Matrix gateway (`services/gateway/`):** path traversal/encoding defenses, JWT scope validation, self-only route enforcement, `/sync` & `/messages` event timestamp filtering, `keys/query` & `keys/claim` scoping, direct-to-Synapse bypass resistance.
2. **Selective history & Megolm key isolation:** `from_join` session rotation behavior, room-scoped JSON key export/import handling, and disclosure of residual metadata/prior-copy limitations.
3. **Daily credential enforcement:** Argon2id verifier parameters, account/device/IP rate limits, timezone rollover boundary, encrypted email outbox retry lifecycle.
4. **Browser E2EE & session security:** CSP/XSS surface, cookie flags (`HttpOnly`, `Secure`, `SameSite=Lax`), CSRF origin checks, OAuth PKCE/state/nonce validation, IndexedDB isolation per `(group, device)`.
