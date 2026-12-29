# Implementation status ledger

Last updated: 2026-12-29

## Purpose

Central checkpoint for PrivateCircle. This ledger reflects verified source code, Git history, and automated test results — never assume something works without checking the code and tests.

## Current phase

**Phases 0–6 engineering deliverables complete on `main`.** Only external human/third-party pre-public-beta actions remain (independent security audit, free-tier hosting selection/authorization, production Google OAuth consent screen).

### Merged pull requests on `main`

- **PR #1** (`codex/feature-auth-groups` → `638de3d`): Foundation, Google OIDC, revocable sessions, dashboard, group creation, initial Drizzle schema (`0000`–`0001`).
- **PR #2** (`codex/docs-merge-complete-features` → `3d602ba`): Branch/merge policy in `AGENTS.md`.
- **PR #3** (`codex/feature-matrix-gateway` → `84b5536`): Matrix gateway, PC-ARCH-02/03 provisioning (`0002`–`0006`), device verification, daily code rotation & retry worker, browser Rust/WASM E2EE chat UI, live Megolm proof, invite/accept/remove room sync, members UI, Compose internal network isolation.
- **PR #4** (`codex/feature-group-admin-settings` → `03f7001`): Expanded `AGENTS.md`, reconciled status ledger, `/groups/[groupId]/settings`, role/history/invite controls, transactional 100-member cap, manual soft-delete & 14-day restore.
- **PR #5** (`codex/feature-inactivity-lifecycle` → `99c4805`): 30/45/59-day inactivity lifecycle sweeps, gateway encrypted-send activity hook, warning banners.
- **PR #6** (`codex/feature-ownership-transfer` → `1ce661b`): Atomic owner-to-member ownership transfer API & settings UI.
- **PR #7** (`codex/feature-account-notifications` → `bdcc375`): `notification_preferences` migration (`0007_stiff_brood.sql`), `/api/v1/me` profile/delete/notifications routes, `/settings`, `/notifications`, `/security` pages, dashboard navigation links.
- **PR #8** (`codex/feature-messaging-ux` → `0380208`): Replies (`m.in_reply_to`), reactions (`m.annotation`), same-sender edits (`m.replace`), redaction with copy notice, typing indicators, read receipts, presence pills, local-only decrypted search, content-free browser notifications.
- **PR #9** (`codex/feature-ci-pipeline` → `e4ce09f`): GitHub Actions CI workflow (`.github/workflows/ci.yml`), landing page `/security` links, status ledger update.
- **PR #10** (`codex/feature-e2ee-key-sharing` → `db1ed17`): Recovery-key backup restore, room-scoped Megolm key JSON export/import (`all_history` client-side workflow), and cross-signing UIA stage diagnostics.
- **Active branch:** `codex/feature-phase6-verification` (PR #11 pending) — OIDC callback tests, CSRF origin tests, Drizzle migration integrity test, `docs/OPERATIONS_RUNBOOK.md`, updated `README.md`, and final status ledger.

## Feature status matrix

| Feature | Overall | Backend | Frontend | Database | Integration | Automated tests | Branch / commit | Notes |
|---|---|---|---|---|---|---|---|---|
| Google OIDC & revocable sessions | MERGED | Done | Done | Done (0000–0001) | Done | `callback/route.test.ts`, `http.test.ts` | `main` (`638de3d`, PR #11) | — |
| Group creation & dashboard | MERGED | Done | Done | Done | Done | `daily-code.test.ts` | `main` (`638de3d`, `84b5536`, `03f7001`) | — |
| PC-ARCH-02/03 Matrix identity & room provisioning | MERGED | Done | Done | Done (0006) | Done (live Synapse) | `synapse-admin.test.ts`, `matrix-provisioning.test.ts`, `synapse-integration.test.ts` | `main` (`84b5536`) | — |
| Scoped Fastify Matrix gateway & network isolation | MERGED | Done | N/A | Uses existing tables | Done (live Synapse) | `authz.test.ts`, `gateway-credential.test.ts`, `matrix-token-crypto.test.ts`, `network-isolation.test.ts`, `synapse-integration.test.ts` | `main` (`84b5536`) | External security audit required before public beta |
| Device registration, verification & revocation | MERGED | Done | Done (`/devices`) | Done | Done | `device-auth.test.ts` | `main` (`84b5536`) | UIA stages surfaced honestly without storing Matrix passwords |
| Daily code generation, validation, rotation & retry worker | MERGED | Done | Done | Done | Done (`worker:once` sent 1 live email via Resend) | `daily-code.test.ts` | `main` (`84b5536`) | Local `.env.local` has all keys set (zero placeholders) |
| Browser `matrix-js-sdk` Rust/WASM E2EE chat, recovery & key sharing | MERGED | Gateway | Done (`EncryptedChatClient`) | Synapse E2EE | Done (`megolm-history-gate.test.ts`) | `matrix-browser-utils.test.ts`, `megolm-history-gate.test.ts` | `main` (`84b5536`, `db1ed17`) | Cross-signing UIA reset requires Matrix password (never stored by app); room-scoped export/import implemented |
| Member invitations, acceptance & removal + Matrix room sync | MERGED | Done | Done | Done | Done | `invitations.test.ts`, `synapse-admin.test.ts` | `main` (`84b5536`) | — |
| Group settings, role/history/invite revoke, 100-member cap & soft-delete/restore | MERGED | Done | Done (`/groups/[groupId]/settings` + `GroupMembersPanel`) | Uses existing `groups` columns | Done | `group-management.test.ts` | `main` (`03f7001`) | — |
| Inactivity lifecycle (30/45/59-day sweeps + message activity hook) | MERGED | Done (`lifecycle-worker.ts` + gateway hook) | Done (warning banners & locked state) | Uses existing `groups` columns | Done (`worker:once` live) | `inactivity-lifecycle.test.ts` | `main` (`99c4805`) | — |
| Ownership transfer & emergency operator runbook | MERGED | Done (`POST .../ownership-transfer`) | Done (`GroupSettingsForm`) | Atomic `FOR UPDATE` | Done | `group-management.test.ts` | `main` (`1ce661b`, PR #11) | Emergency workflow documented in `docs/OPERATIONS_RUNBOOK.md` |
| Account settings, profile edit & account deletion | MERGED | Done (`/api/v1/me/{,profile,delete}`) | Done (`/settings`, `AccountSettingsForm`) | Done | Done | `account.test.ts` | `main` (`bdcc375`) | — |
| Notifications page, preferences & `/security` page | MERGED | Done (`/api/v1/me/notifications`) | Done (`/notifications`, `/security`, `/` links) | Done (`0007_stiff_brood.sql` applied locally) | Done | `account.test.ts` | `main` (`bdcc375`, `e4ce09f`) | — |
| Rich messaging UX (replies, reactions, edits, redaction, typing, receipts, presence, local search, content-free notifications) | MERGED | Gateway allowlist | Done (`EncryptedChatClient`) | Synapse E2EE | Done | `matrix-browser-utils.test.ts` | `main` (`0380208`) | — |
| CI/CD pipeline (lint/typecheck/test/build/audit) & migration integrity | MERGED | — | — | `db-migrations.test.ts` | GitHub Actions passing | `.github/workflows/ci.yml` | `main` (`e4ce09f`, PR #11) | Read-only CI; deploys require separate approval |
| Operations runbook (emergency transfer, timezone boundary, backup drill, free-tier & audit scope) | IN_PROGRESS | — | — | — | — | Docs | `codex/feature-phase6-verification` | PR #11 pending |

## Local runtime & live verification evidence (2026-12-29)

- **Environment check (`.env.local`):** All 23 configured variables verified present with zero placeholder values.
- **Docker containers healthy:** `privatecircle-app-db-1` (5432), `privatecircle-synapse-db-1` (internal 5432), `privatecircle-synapse-1` (8008).
- **Database migrations:** `node --env-file=.env.local ./node_modules/drizzle-kit/bin.cjs migrate` applied cleanly (including `0007_stiff_brood.sql`).
- **Live worker sweep (`npm run worker:once`):** succeeded; checked 2 groups, processed inactivity & rotation, and delivered 1 queued email via Resend (`"sent":1`).
- **Live servers:** Matrix gateway (`http://localhost:4100/healthz` → `{"status":"ok"}`) and Next.js (`http://localhost:3000/`: `/` → `200`, `/security` → `200`, `/settings` → `307`).
- **Live integration suite (`npm run test:integration`):** **2 passed (2)** against live PostgreSQL, Synapse 1.167.1, Fastify gateway, and real Rust/WASM crypto (`megolm-history-gate.test.ts` + `synapse-integration.test.ts`).
- **GitHub Actions CI (PR #10 `db1ed17`):** passed in 1m2s; GitGuardian passed in 1s.
- **Security audit (`npm audit --audit-level=high`):** 0 vulnerabilities.

## External / human-only gates before public beta

- **Independent third-party security review** of the custom Matrix gateway, selective history controls, and browser E2EE client (scope in `docs/OPERATIONS_RUNBOOK.md`).
- **Free-tier hosting provider selection & explicit deployment authorization** (no public deployment or paid cost is authorized).
- **Production Google OAuth consent screen & redirect URI** when moving beyond `http://localhost:3000`.
- **Two-browser manual visual check** (owner + invited member) on the live local app for final UX sign-off.
