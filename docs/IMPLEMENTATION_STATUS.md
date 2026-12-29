# Implementation status ledger

Last updated: 2026-12-29

## Purpose

Central checkpoint for PrivateCircle. This ledger reflects verified source code, Git history, and automated test results — never assume something works without checking the code and tests.

## Current phase

**Phase 4 — Implementation (approved).** User approved implementation (`APPROVE IMPLEMENTATION`) and architecture decisions PC-ARCH-02 and PC-ARCH-03.

- **Merged to `main`:**
  - PR #1 (`codex/feature-auth-groups`) → `638de3d` (foundation, Google OIDC, sessions, dashboard, group creation, initial Drizzle schema)
  - PR #2 (`codex/docs-merge-complete-features`) → `3d602ba` (branch/merge policy)
  - PR #3 (`codex/feature-matrix-gateway`) → `84b5536` (Matrix gateway, PC-ARCH-02/03 provisioning, device verification, daily code rotation & retry worker, browser Rust/WASM E2EE chat UI, live Megolm proof, invite/accept/remove room sync, members UI, Compose internal network isolation)
- **Active branch:** `codex/feature-group-admin-settings` (branched from `main` at `84b5536`) — Group settings, role/history/invite management, 100-member cap, and manual soft-delete/14-day restore.
- **Uncommitted user change preserved:** `AGENTS.md` (expanded engineering instructions).

## Feature status matrix

| Feature | Overall | Backend | Frontend | Database | Integration | Automated tests | Branch / commit | Blockers / remaining |
|---|---|---|---|---|---|---|---|---|
| Google OIDC & revocable sessions | MERGED | Done | Done | Done (0000–0001) | Done | Manual/local verified | `main` (`638de3d`) | Automated OIDC callback test pending |
| Group creation & dashboard | MERGED | Done | Done | Done | Done | Unit (`daily-code.test.ts`) | `main` (`638de3d`, `84b5536`) | — |
| PC-ARCH-02/03 Matrix identity & room provisioning | MERGED | Done | Done | Done (0006) | Done | `synapse-admin.test.ts`, `matrix-provisioning.test.ts`, `synapse-integration.test.ts` | `main` (`84b5536`) | — |
| Scoped Fastify Matrix gateway & network isolation | MERGED | Done | N/A | Uses existing tables | Done (live Synapse) | `authz.test.ts`, `gateway-credential.test.ts`, `matrix-token-crypto.test.ts`, `network-isolation.test.ts`, `synapse-integration.test.ts` | `main` (`84b5536`) | Independent external security review before public beta |
| Device registration, verification & revocation | MERGED | Done | Done (`/devices`) | Done | Done | `device-auth.test.ts` | `main` (`84b5536`) | Cross-signing UIA still pending |
| Daily code generation, validation, rotation & retry worker | MERGED | Done | Done | Done | Done (`worker:once`) | `daily-code.test.ts` | `main` (`84b5536`) | `RESEND_API_KEY` not configured locally (uses `npm run dev:outbox`) |
| Browser `matrix-js-sdk` Rust/WASM E2EE chat (core text) | MERGED | Gateway | Done (`EncryptedChatClient`) | Synapse E2EE | Done (`megolm-history-gate.test.ts`) | `matrix-browser-utils.test.ts`, `megolm-history-gate.test.ts` | `main` (`84b5536`) | Replies/reactions/edit/delete, typing, receipts, presence, local search, browser notifications, cross-signing UIA, `all_history` key-forwarding UX |
| Member invitations, acceptance & removal + Matrix room sync | MERGED | Done | Done | Done | Done | `invitations.test.ts`, `synapse-admin.test.ts` | `main` (`84b5536`) | — |
| Group settings, role/history/invite revoke, 100-member cap & soft-delete/restore | VERIFIED | Done | Done (`/groups/[groupId]/settings` + `GroupMembersPanel`) | Uses existing `groups` columns | Done | `group-management.test.ts` | `codex/feature-group-admin-settings` | Ready for PR merge (manual browser check optional) |
| Inactivity lifecycle (30/45/59-day sweeps + message activity hook) | NOT_STARTED | Not started | Partial (locked state shown) | Schema columns exist | Not started | Not started | — | Next Phase 4 feature |
| Ownership transfer & emergency operator workflow | NOT_STARTED | Not started | Not started | Not started | Not started | Not started | — | Operational review wording open |
| Account settings, profile edit & account deletion | NOT_STARTED | Not started | Not started | Schema columns exist | Not started | Not started | — | — |
| Notifications page & preferences | NOT_STARTED | Not started | Not started | Not started | Not started | Not started | — | — |
| CI/CD pipeline (lint/typecheck/test/build/audit) | NOT_STARTED | — | — | — | — | — | — | Required before first release |

## Reconciled discrepancies (2026-12-29)

Removed stale entries from prior checkpoints that conflicted with `main` (`84b5536`):
- PR #3 (`codex/feature-matrix-gateway`) is **already merged** and deleted locally; removed statements claiming it was still open or lacked Synapse integration proof.
- Identity provisioning, room membership sync, SDK bootstrap routes, adversarial path/self-only gateway tests, recovery-key/backup bootstrap (`getSecretStorageKey`), `disableVoip: true`, daily rotation/retry worker (`lifecycle-worker.ts`, `run-worker.ts`), members UI, `/invitations/[token]`, and `compose.isolated.yaml` are all merged on `main`.
- Note: stale remote-tracking refs (`origin/codex/*`) remain locally until `git fetch --prune` is run.

## Verification evidence

- Baseline on `main` (`84b5536`), 2026-12-29:
  - `npm run typecheck` — passed
  - `npm run gateway:typecheck` — passed
  - `npm run lint` — passed
  - `npx vitest run --maxWorkers=4` — passed, 11 files / 48 tests (2 live integration files skipped when `RUN_LOCAL_INTEGRATION` is unset)
- Prior live integration evidence merged in PR #3 (`84b5536`):
  - `npm run test:integration` — passed live against local PostgreSQL, Synapse 1.167.1, and Fastify gateway (`synapse-integration.test.ts` + `megolm-history-gate.test.ts`: ciphertext-only storage, Megolm `session_id` rotation on `from_join` join, real decryption through gateway, traversal/double-encoding/self-only/cross-group/revocation denials)
  - `npm run worker:once` — passed live against local PostgreSQL
  - `docker compose -f compose.yaml -f compose.isolated.yaml config` — verified zero host ports on `app-db`, `synapse-db`, and `synapse`, and `synapse` strictly on `matrix_internal`
  - `npm run matrix:setup` & `npm run matrix:bootstrap-admin` — passed locally (Synapse 1.167.1, federation disabled, open registration disabled)
  - `npm audit` — zero vulnerabilities (checked 2026-12-28)
- `codex/feature-group-admin-settings` verification, 2026-12-29:
  - `npm run typecheck` — passed
  - `npm run gateway:typecheck` — passed
  - `npm run lint` — passed
  - `npx vitest run --maxWorkers=4` — passed, 12 files / 55 tests (2 live integration files skipped when `RUN_LOCAL_INTEGRATION` is unset)
  - `npm run build` — passed; generated `/groups/[groupId]/settings`, `/api/v1/groups/[groupId]`, `/api/v1/groups/[groupId]/restore`, and `/api/v1/groups/[groupId]/invitations/[invitationId]`

## Blocking risks and decisions

- Free-tier infrastructure has no production SLA and may suspend or expire data/services; exact beta provider remains unselected.
- External security review of the custom Matrix gateway and selective history behavior is required before any public beta.
- Cross-signing UIA handling (Synapse requires interactive auth for `keys/device_signing/upload`) and explicit `all_history` Megolm key forwarding remain open Phase 5 items.
- Emergency owner-transfer review wording and timezone-change boundary behavior need final operational definition.
- Do not deploy publicly or incur paid costs without explicit authorization.
