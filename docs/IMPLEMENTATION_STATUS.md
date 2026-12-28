# Implementation status ledger

Last updated: 2026-12-28

## Purpose

This is the short, current checkpoint for PrivateCircle. Update it whenever a discovery decision, documentation revision, implementation milestone, test result, deployment action, or blocker changes. A future contributor or AI session should read this file and the linked relevant docs first to understand current progress without re-reading every source file.

This ledger is a navigation aid, not proof that code behaves as documented. Before changing or asserting implementation behavior, inspect the relevant code and tests. Keep this page concise; put detailed requirements, design, and test evidence in the linked documents.

## Current phase

**Phase 4 — Implementation (approved).** The user gave the exact instruction `APPROVE IMPLEMENTATION`. Foundation PR #1 merged to `main` at `638de3d`; merge policy PR #2 at `3d602ba`; completed branches were deleted. User approved PC-ARCH-03: one Matrix user per member/group, one Matrix device per browser device, one room per group. Current work is isolated on `codex/feature-matrix-gateway`. Gateway/history/E2EE verification gates remain open. Do not deploy or incur paid costs.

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
- Device registration creates a pending device record and sets an HttpOnly cookie. No device approval/recovery flow exists yet, so daily validation denies pending devices. Cookie lookup is scoped to the signed-in account and excludes revoked devices.
- Owner email delivery is attempted during group creation. Failed/missing-provider delivery remains encrypted in the outbox; no retry worker or daily credential rotation job exists.
- The Matrix SDK is installed but not connected. Synapse room/user/device provisioning, key-sharing, and chat are not implemented. The gateway proxy remains a prototype and is not connected to the running local homeserver.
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
- Added a reproducible local Synapse setup command and generated local-only credentials in ignored `.env.local`. The homeserver and its separate PostgreSQL database run on loopback; public registration and federation are disabled. This provides infrastructure only, not app identity/room provisioning or an E2EE chat flow.
- Added authenticated AES-256-GCM token-envelope helpers and scoped gateway JWT helpers with automated tests. Added an HTTP proxy prototype that uses the encrypted matching token upstream; identity provisioning is still required before traffic can succeed.

## Verification evidence

- `npm run typecheck` — passed on 2026-12-28 after the PC-ARCH-03 policy fixture update.
- `npm test` — passed, 5 files / 19 tests, on 2026-12-28.
- `npm run lint` — passed on 2026-12-28.
- `npm run build` — passed on 2026-12-28; generated routes include device registration and daily access validation.
- `npm audit` — passed with zero vulnerabilities on 2026-12-28.
- `npm run db:generate` — passed with no schema changes after migration 0006 was generated. `npm run db:migrate` — passed against the local PostgreSQL 17 Compose service after aligning the local URL with the service password.
- `npm run gateway:typecheck` — passed on 2026-12-28 for the scoped Fastify proxy.
- `npm run matrix:setup` — passed and is idempotent against the generated homeserver config. Synapse 1.167.1 health/version endpoint returned successfully; public registration returned 403; federation listener path returned 404. The dedicated database initialized with Synapse's required `C` collation.
- PostgreSQL migrations and app connectivity are verified locally. Synapse 1.167.1 is running with its own local database. Group/user/device provisioning, browser crypto, gateway-to-Synapse flow, email delivery, and backup integration remain unverified end-to-end.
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
