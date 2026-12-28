# Implementation status ledger

Last updated: 2026-12-28

## Purpose

This is the short, current checkpoint for PrivateCircle. Update it whenever a discovery decision, documentation revision, implementation milestone, test result, deployment action, or blocker changes. A future contributor or AI session should read this file and the linked relevant docs first to understand current progress without re-reading every source file.

This ledger is a navigation aid, not proof that code behaves as documented. Before changing or asserting implementation behavior, inspect the relevant code and tests. Keep this page concise; put detailed requirements, design, and test evidence in the linked documents.

## Current phase

**Phase 4 — Implementation (approved).** The user gave the exact instruction `APPROVE IMPLEMENTATION`. Foundation PR #1 merged to `main` at `638de3d`; merge policy PR #2 at `3d602ba`; completed branches were deleted. User approved PC-ARCH-03: one Matrix user per member/group, one Matrix device per browser device, one room per group. `codex/feature-matrix-gateway` completed the provisioning, device verification, gateway hardening, browser Rust/WASM E2EE chat UI, live Megolm rotation/`from_join` proof, invite/accept/remove room sync, daily rotation/retry worker, members UI, and Compose network isolation milestone and is ready for PR merge into `main`. Remaining roadmap work includes cross-signing UIA, explicit `all_history` key forwarding UX, inactivity 30/45/59-day jobs, and CI/CD before first release. Do not deploy or incur paid costs.

## Completed

- Read `AGENTS.md` and `docs/PROJECT_BRIEF.md` in full.
- Inspected the initial repository read-only. At that time it contained the two instruction/brief files; it was not a Git repository.
- Completed product discovery with the user; recorded product, security, lifecycle, scale, and cost decisions.
- Drafted `README.md` and the PRD, architecture, database, API, security/encryption, threat model, UI/UX, lifecycle, testing, infrastructure, roadmap, decisions, and documentation index.
- Identified strict per-device/per-group Matrix authorization and selective room history as blocking feasibility/security gates.
- Added the requested progress ledger.
- Created and pushed the initial documentation commit `c2352d3`; created remote `main` from that baseline.
- Created and pushed `codex/privatecircle-implementation` and `codex/feature-auth-groups`; feature branch has commits through `2613eff`.
- Merged PR #1 (`codex/feature-auth-groups`) into `main` after local lint/typecheck/tests/build passed and GitGuardian passed. Deleted the completed feature branch and redundant `codex/privatecircle-implementation` branch.
- Added completed-feature merge policy in `AGENTS.md`; merged PR #2 to `main` and deleted its branch.
- Added the required completed-feature merge policy to `AGENTS.md`; merged PR #2 into `main` at `3d602ba` and deleted `codex/docs-merge-complete-features`.
- Created and pushed `codex/feature-matrix-gateway` from merged `main`.
- Verified registry versions for Next.js 16.5.3, matrix-js-sdk 45.4.0, React 19.3.1, Drizzle ORM 0.45.4, openid-client 6.9.1, and Fastify 5.12.10. Dependencies are installed; `npm audit` currently reports zero vulnerabilities.
- Installed the web/crypto/database/gateway dependencies and approved npm lifecycle scripts only for `argon2` and `esbuild`; npm reported zero vulnerabilities at install time.
- Added Next.js landing, session/OIDC callback structure, dashboard, group creation UI/API, initial Drizzle schema, `.env.example`, and a pure Matrix gateway authorization policy module.
- Added gateway-policy, timezone, and Argon2id tests. Ten tests pass; lint, typecheck, and production build passed after cleanup.

## Remaining work

1. Validate a per-device, per-group Matrix gateway on every required API path.
2. Validate selective history/key release and E2EE behavior.
3. Complete device approval/recovery, invitations, lifecycle jobs, email retries, room provisioning, and messaging.
4. Run integration, security, and recovery tests; update docs and this ledger with evidence.
5. Do not deploy or spend money without separate authorization.

## Current work

- The Matrix gateway now has a Fastify proxy prototype. It verifies short-lived scoped credentials, rechecks membership and daily grants in PostgreSQL, decrypts only the matching identity's Matrix access token, restricts rooms and key-routing user IDs to that group, and filters timeline responses for `from_join`. This has unit/type coverage but no Synapse integration proof.
- The gateway and membership/device identity model are still incomplete: identity provisioning and room membership automation do not exist, many SDK routes need compatibility review, and direct-network bypass and response filtering have not been adversarially tested. Local Synapse 1.167.1 now runs on loopback with federation and public registration disabled; it is not connected to app provisioning or the browser SDK yet. `/sync` carries opaque Olm messages; the selected Matrix user per member/group isolates those messages by group, while the gateway must still enforce every browser-device grant. See the [Matrix Client-Server API](https://spec.matrix.org/latest/client-server-api/) and [matrix-js-sdk Crypto API](https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoApi.html).
- Daily credential creation generates a per-group/date code, stores an Argon2id verifier and keyed fingerprint, and queues the code only in an AES-256-GCM encrypted outbox for owner email. The validation API checks active membership, a verified browser device, and a provisioned identity for that group before checking the current credential and recording a device/group grant. It does not enforce access to Matrix traffic.
- Device registration creates a pending device record and sets an HttpOnly cookie. Added `src/lib/device-auth.ts`, `GET /api/v1/me/devices`, `POST /api/v1/me/devices/[deviceId]/verify`, `DELETE /api/v1/me/devices/[deviceId]`, and `/devices` UI: a user's very first device can complete initial onboarding verification (serialized per user row lock), while subsequent devices require approval from an already verified device (no self-approval). Revoking a device invalidates its active grants, clears encrypted device identity tokens, and best-effort deletes matching Synapse devices. Browser-side `matrix-js-sdk` cross-signing and recovery-key flows are not yet connected.
- Added `POST /api/v1/groups/[groupId]/provision` and `GET /api/v1/groups/[groupId]/daily-access/status`, and wired real device/identity/room/daily-code state into `/dashboard` and `/groups/[groupId]`. Verified owners can initialize the encrypted room and device identity, and verified members with a ready room can submit the daily code; chat remains honestly closed until browser-side Matrix E2EE is connected.
- Owner email delivery is attempted during group creation and daily rotation. Added `src/lib/lifecycle-worker.ts` and `scripts/run-worker.ts` (`npm run worker:once`, `npm run worker:dev`) for idempotent daily rotation across active groups plus exponential-backoff email retries and expired-payload scrubbing.
- Added member/invitation APIs (`GET /api/v1/groups/[groupId]/members`, `POST /api/v1/groups/[groupId]/members/invitations`, `POST /api/v1/invitations/[token]/accept`, `DELETE /api/v1/groups/[groupId]/members/[userId]`) with SHA-256-hashed 24h tokens, verified-email matching, owner-only permissions, and audit events. Wired `syncMemberIntoGroupRoom` into `POST /api/v1/groups/[groupId]/provision` for non-owner members and `kickFromRoom` + `deactivateMatrixUser` into member removal (no admin bot joined to encrypted rooms).
- Added browser-side `matrix-js-sdk` 45.4.0 Rust/WASM client (`src/lib/matrix-browser-client.ts`), isolated store/timeline helpers (`src/lib/matrix-browser-utils.ts`), and encrypted chat UI (`src/components/encrypted-chat-client.tsx`), wired into `/groups/[groupId]` after daily-code validation. Uses an isolated per-`(group, device)` IndexedDB crypto store prefix, keeps the scoped gateway credential in memory only, verifies `isEncryptionEnabledInRoom` before sending, supplies a transient in-memory `getSecretStorageKey` callback during recovery-key/backup bootstrap, disables VoIP TURN polling (`disableVoip: true`), preflights gateway `/healthz`, and serializes init per store prefix against React Strict Mode double-mounts.
- Added the Members & Invitations UI (`src/components/group-members-panel.tsx`), `/invitations/[token]` acceptance page (`src/app/invitations/[token]/page.tsx`, `src/components/accept-invitation-button.tsx`), and fixed invite email URLs to point to the browser page.
- The app can render landing/dashboard/create-group routes. Google sign-in remains inactive without configured Google credentials; DB-backed flows need a running PostgreSQL instance and migrations.
- Added durable revocable app sessions, Google OIDC state/nonce/PKCE validation, same-origin write checks, daily credential generation/Argon2id verifier utilities, timezone-aware calendar windows, and persistent group-creation rate buckets.
- Generated PostgreSQL migrations 0000–0006 and applied them to the local Compose database.
- Google OAuth and local PostgreSQL are configured and have been used through group creation. Email delivery has no provider key; deployment provider credentials remain unconfigured.
- Local PostgreSQL 17 is running through Docker Compose and migrations 0000–0006 have been applied successfully. `.env.local` is ignored by Git and contains local-only settings.
- Exact free-tier provider remains unselected; no external resources created.
- Normalized Matrix identity mappings into one `group_member_identities` row per app membership and one `group_device_identities` row per browser device. Migration 0006 backfills the new relationship and resets device tokens for reprovisioning. Synapse provisioning/room membership integration is not implemented.
- User approved PC-ARCH-03 after a cross-signing review: one Matrix user per member/group, distinct Matrix device/token per browser device. Architecture, database, requirements, and security docs record the revised choice and its remaining identity provisioning, history-filtering, and verification requirements.
- Added the repository rule to create automated test cases for every new feature. CI/CD is recorded as a first-release readiness task.
- User approved PC-ARCH-02: distinct Matrix access token per group/device identity, encrypted at rest with an external key; browser receives only a short-lived scoped gateway credential.
- Added a reproducible local Synapse setup command and generated local-only credentials in ignored `.env.local`. The homeserver and its separate PostgreSQL database run on loopback; public registration and federation are disabled. Added `--bootstrap-admin` (`npm run matrix:bootstrap-admin`) to create the local Synapse admin account and save `SYNAPSE_ADMIN_TOKEN` in ignored `.env.local`.
- Added server-side Synapse administration and provisioning modules (`src/lib/synapse-admin.ts` and `src/lib/matrix-provisioning.ts`) implementing PC-ARCH-03: opaque PII-free Matrix user IDs per membership, distinct Matrix devices and AES-256-GCM-encrypted access tokens per browser device (using ephemeral CSPRNG passwords with `logout_devices: false`), private invite-only Megolm-encrypted room creation by the creator's device token (no admin bot joined to encrypted rooms), and inviter/invitee room sync. These modules are not yet wired into the group-creation/device-verification UI or API routes.
- Added automated unit tests (`src/lib/synapse-admin.test.ts`, `src/lib/matrix-provisioning.test.ts`) and a live end-to-end integration test (`src/lib/synapse-integration.test.ts`, run via `npm run test:integration`) covering provisioning, `from_join` filtering, cross-group isolation, room state/membership checks, and immediate grant revocation against local PostgreSQL, Synapse, and the Fastify gateway.
- Added authenticated AES-256-GCM token-envelope helpers and scoped gateway JWT helpers with automated tests. Added an HTTP proxy prototype that uses the encrypted matching token upstream; live integration tests now cover core `/whoami`, `/sync`, `/messages`, `/send`, `/keys/query`, and bypass paths.

## Verification evidence

- `npm run typecheck` — passed on 2026-12-28 after adding device management, provisioning, and daily-access status APIs/UI.
- `npm test` — passed, 11 files / 48 tests (2 live integration files skipped when `RUN_LOCAL_INTEGRATION` is unset), on 2026-12-29.
- `npm run lint` — passed on 2026-12-29.
- `npm run build` — passed on 2026-12-29; Turbopack compiled `matrix-js-sdk` 45.4.0 + `@matrix-org/matrix-sdk-crypto-wasm` 19.3.1 cleanly and generated member/invite/accept/remove, rotation, `/devices`, and provisioning routes.
- `npm run worker:once` — passed on 2026-12-29 against local PostgreSQL (checked 1 active group, scrubbed 1 expired encrypted email payload, scheduled backoff retry for 1 queued email).
- Gateway network isolation — added `compose.isolated.yaml` overlay, `internal: true` networks (`app_internal`, `matrix_internal`) in `compose.yaml`, and `src/lib/network-isolation.test.ts` validating zero host ports on DBs/Synapse in the isolated overlay and loopback-only bindings in dev. Merged Compose config validated with `docker compose -f compose.yaml -f compose.isolated.yaml config`.
- `npm audit` — passed with zero vulnerabilities on 2026-12-28.
- `npm run db:generate` — passed with no schema changes after migration 0006 was generated. `npm run db:migrate` — passed against the local PostgreSQL 17 Compose service after aligning the local URL with the service password.
- `npm run gateway:typecheck` — passed on 2026-12-28 for the scoped Fastify proxy.
- `npm run matrix:setup` — passed after adding loopback-only `rc_login` headroom to avoid Synapse's default 0.17/s login throttle when all server-side device provisioning originates from one backend IP. Synapse 1.167.1 health/version endpoint returned successfully; public registration returned 403; federation listener path returned 404.
- `npm run matrix:bootstrap-admin` — passed on 2026-12-28; created local admin account and wrote `SYNAPSE_ADMIN_TOKEN` to ignored `.env.local`.
- `npm run test:integration` — **passed** on 2026-12-29 against live local PostgreSQL, Synapse 1.167.1, and the Fastify gateway (`1 passed`, 15.2s). Verified opaque identity provisioning, distinct Matrix devices/encrypted tokens per browser device under one Matrix user (PC-ARCH-03), private invite-only `m.megolm.v1.aes-sha2` room creation with no admin bot joined, `/whoami`, `/devices`, `m.room.encrypted` send, `from_join` filtering on `/messages`, `/sync`, `/event`, and `/context`, pagination backward-step filtering, SDK bootstrap routes (`filter`, `pushrules`, `account_data`, per-room `account_data`, `presence`, `typing`, `receipt`, `room_keys/version`), self-only enforcement on `filter`/`account_data`/`PUT /presence`, rejection of unauthenticated/query-token/raw-Synapse-token requests, cross-group `/messages`, `/keys/query`, `/keys/claim`, and `sendToDevice` denials (`403`), path traversal / double-encoding denials (`403`), `/join`/`state`/`search` denials (`403`), `/_synapse/admin/v2/users` unmounted (`404`), and immediate block after revoking `device_group_grants` (`403`).
- Gateway hardening caught and fixed three real issues: self-only scoping for per-user `filter`/`account_data`/`PUT /presence`, blocking `..`/double-encoded path traversal before `new URL(...)`, top-level `room_event` `from_join` filtering, per-room `account_data` routing, and `keys_claim` response filtering.
- `src/lib/megolm-history-gate.test.ts` — **passed** on 2026-12-29 against live local PostgreSQL, Synapse 1.167.1, and the Fastify gateway (`1 passed`, 3.8s test / 6.1s total) using **two real `matrix-js-sdk` 45.4.0 Rust/WASM clients**. Proved: (a) plaintext never leaves the sender or appears in Synapse (`m.room.encrypted`, `m.megolm.v1.aes-sha2`), (b) Megolm `session_id` rotates when a `from_join` member joins so prior session keys are separated, (c) the `from_join` member decrypts post-join messages through the gateway via real Olm key-share + Megolm decryption, (d) pre-join events remain inaccessible (`403`/`404`), and (e) the only non-2xx SDK calls during live sync were `v1/rtc/transports` (`403`, out of scope) and `room_keys/version` (`404`, no backup yet). Explicit `all_history` key forwarding/backup sharing for newly added `all_history` members remains a follow-up UI/crypto workflow; room `history_visibility` remains strictly `"joined"`.
- `src/lib/synapse-admin.ts` captures Synapse `retry_after_ms` on `429 M_LIMIT_EXCEEDED` without leaking secrets in error messages.
- `src/lib/daily-credential-service.ts`, `POST /api/v1/groups/[groupId]/daily-access/rotate`, and `scripts/show-local-outbox.ts` (`npm run dev:outbox`) cover manual/on-demand daily rotation locally while automated midnight scheduling & email retries remain open.
- PostgreSQL migrations and app connectivity are verified locally. Synapse 1.167.1 is running with its own local database and admin token. Group/user/device provisioning modules are tested against Synapse; wiring them into app routes, device verification UI, browser Rust/WASM crypto, email delivery, and backup integration remain unverified end-to-end.
- Gateway smoke check — passed earlier for local startup, `/healthz`, and same-origin CORS preflight using dummy configuration. A real gateway-to-Synapse flow has not been tested.
- Current feature branch includes the PC-ARCH-03 schema and policy update plus migration 0006. It remains open because identity provisioning, route coverage, and required security properties are incomplete or unverified.

## Blocking risks and decisions

- The custom gateway/history design may not be feasible or safe enough. If it cannot be demonstrated and reviewed, stop and ask the user to change requirements; never silently weaken the daily gate or E2EE.
- Free-tier infrastructure has no production SLA and may suspend or expire data/services.
- Emergency owner-transfer review and timezone-change boundary behavior need final operational wording.

## Update format

At each milestone, update:

- **Done:** concrete deliverables, with links.
- **In progress:** current task and owner/next action.
- **Remaining:** next work items in dependency order.
- **Blocked:** decision or technical proof needed, and why.
- **Verification:** exact checks run and outcome; do not claim checks that were not run.
- **Last updated:** date.

Do not use “complete” without a link or evidence. Record deviations from approved docs and update those docs in the same milestone.
