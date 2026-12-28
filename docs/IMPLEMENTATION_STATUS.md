# Implementation status ledger

Last updated: 2026-12-28

## Purpose

This is the short, current checkpoint for PrivateCircle. Update it whenever a discovery decision, documentation revision, implementation milestone, test result, deployment action, or blocker changes. A future contributor or AI session should read this file and the linked relevant docs first to understand current progress without re-reading every source file.

This ledger is a navigation aid, not proof that code behaves as documented. Before changing or asserting implementation behavior, inspect the relevant code and tests. Keep this page concise; put detailed requirements, design, and test evidence in the linked documents.

## Current phase

**Phase 4 — Implementation (approved).** The user gave the exact instruction `APPROVE IMPLEMENTATION`. Foundation PR #1 merged to `main` at `638de3d`; merge policy PR #2 at `3d602ba`; completed branches were deleted. User approved PC-ARCH-01: separate Matrix identity per group and browser device, one room per group. Current work is isolated on `codex/feature-matrix-gateway`. Gateway/history/E2EE verification gates remain open. Do not deploy or incur paid costs.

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

- The current gateway work is only a policy classifier/unit-test prototype. It is not an HTTP proxy and does not prove end-to-end enforcement.
- The prototype fails closed for client membership operations and blocks opaque to-device delivery unless all active groups are unlocked. User selected the separate Matrix identity per group/device approach to isolate this traffic; implementation and route coverage remain incomplete.
- Current Matrix feasibility blocker: `/sync` carries both room timelines and to-device events, and the latter carry Olm-encrypted payloads. A gateway cannot identify the room/group from those ciphertexts. Synapse third-party rules callbacks validate incoming events; they do not provide the required per-device response filtering for sync/history. A route classifier alone cannot satisfy the approved group gate or per-member history rule. See the [Matrix Client-Server API](https://spec.matrix.org/latest/client-server-api/) and [Synapse third-party rules callbacks](https://element-hq.github.io/synapse/latest/modules/third_party_rules_callbacks.html).
- Daily credential creation generates a per-group/date code, stores an Argon2id verifier and keyed fingerprint, and queues the code only in an AES-256-GCM encrypted outbox for owner email. The validation API checks active membership, a verified browser device, and a provisioned identity for that group before checking the current credential and recording a device/group grant. It does not enforce access to Matrix traffic.
- Device registration creates a pending device record and sets an HttpOnly cookie. No device approval/recovery flow exists yet, so daily validation denies pending devices. Cookie lookup is scoped to the signed-in account and excludes revoked devices.
- Owner email delivery is attempted during group creation. Failed/missing-provider delivery remains encrypted in the outbox; no retry worker or daily credential rotation job exists.
- The Matrix SDK is installed but not connected. No Synapse room, Matrix user/device, gateway proxy, key-sharing, or chat path is implemented.
- The app can render landing/dashboard/create-group routes. Google sign-in remains inactive without configured Google credentials; DB-backed flows need a running PostgreSQL instance and migrations.
- Added durable revocable app sessions, Google OIDC state/nonce/PKCE validation, same-origin write checks, daily credential generation/Argon2id verifier utilities, timezone-aware calendar windows, and persistent group-creation rate buckets.
- Generated the initial and follow-up PostgreSQL migrations. Migration execution is pending because Docker Desktop's daemon is unavailable in this environment.
- Google credentials and deployment provider credentials are not present; integration structure can be implemented, but live OAuth/provider verification will need supplied credentials.
- Docker Desktop is installed but its daemon is unavailable; local PostgreSQL migration execution has not been possible.
- Exact free-tier provider remains unselected; no external resources created.
- Added the `group_device_identities` schema mapping and changed the existing browser identifier to `platformDeviceId`; narrowed the gateway policy prototype to require matching app device, group, Matrix user, and Matrix device IDs. Synapse provisioning/proxy integration is not implemented.
- User approved the group/device-scoped Matrix identity architecture. Architecture, database, requirements, and security docs record the choice and its remaining identity provisioning, history-filtering, and verification requirements.
- Added the repository rule to create automated test cases for every new feature. CI/CD is recorded as a first-release readiness task.

## Verification evidence

- `npm run typecheck` — passed on 2026-12-28.
- `npm test` — passed, 2 files / 9 tests, on 2026-12-28.
- `npm run lint` — passed on 2026-12-28.
- `npm run build` — passed on 2026-12-28; generated routes include device registration and daily access validation.
- `npm audit` — passed with zero vulnerabilities on 2026-12-28.
- `npm run db:generate` — passed; generated schema migration files. `npm run db:migrate` — not run; local Docker daemon is unavailable.
- `npm run gateway:typecheck` — passed after adding group and Matrix identity binding to the policy prototype.
- No Synapse, PostgreSQL, Google OAuth, email, Matrix crypto, gateway proxy, or backup integration has been verified end-to-end.
- Gateway feature branch head after rebase onto current `main`: `f6b6ff5`; branch remains open because the authorization design is incomplete and the required security properties are unverified.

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
