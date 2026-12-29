# Implementation status ledger

Last updated: 2026-12-29

## Purpose

Central checkpoint for PrivateCircle. This ledger reflects verified source code, Git history, and automated test results — never assume something works without checking the code and tests.

## Current phase

**Phase 4 — Implementation (core full-stack vertical slices merged).** User approved implementation (`APPROVE IMPLEMENTATION`) and architecture decisions PC-ARCH-02 and PC-ARCH-03.

### Merged pull requests on `main`

- **PR #1** (`codex/feature-auth-groups` → `638de3d`): Foundation, Google OIDC, revocable sessions, dashboard, group creation, initial Drizzle schema (`0000`–`0001`).
- **PR #2** (`codex/docs-merge-complete-features` → `3d602ba`): Branch/merge policy in `AGENTS.md`.
- **PR #3** (`codex/feature-matrix-gateway` → `84b5536`): Matrix gateway, PC-ARCH-02/03 provisioning (`0002`–`0006`), device verification, daily code rotation & retry worker, browser Rust/WASM E2EE chat UI, live Megolm proof, invite/accept/remove room sync, members UI, Compose internal network isolation.
- **PR #4** (`codex/feature-group-admin-settings` → `03f7001`): Expanded `AGENTS.md`, reconciled status ledger, `/groups/[groupId]/settings`, role/history/invite controls, transactional 100-member cap, manual soft-delete & 14-day restore.
- **PR #5** (`codex/feature-inactivity-lifecycle` → `99c4805`): 30/45/59-day inactivity lifecycle sweeps, gateway encrypted-send activity hook, warning banners.
- **PR #6** (`codex/feature-ownership-transfer` → `1ce661b`): Atomic owner-to-member ownership transfer API & settings UI.
- **PR #7** (`codex/feature-account-notifications` → `bdcc375`): `notification_preferences` migration (`0007_stiff_brood.sql`), `/api/v1/me` profile/delete/notifications routes, `/settings`, `/notifications`, `/security` pages, dashboard navigation links.
- **PR #8** (`codex/feature-messaging-ux` → `0380208`): Replies (`m.in_reply_to`), reactions (`m.annotation`), same-sender edits (`m.replace`), redaction with copy notice, typing indicators, read receipts, presence pills, local-only decrypted search, content-free browser notifications.
- **Active branch:** `codex/feature-ci-pipeline` (PR #9 pending) — GitHub Actions CI workflow (`.github/workflows/ci.yml`), landing page `/security` links, and status ledger update.

## Feature status matrix

| Feature | Overall | Backend | Frontend | Database | Integration | Automated tests | Branch / commit | Blockers / remaining |
|---|---|---|---|---|---|---|---|---|
| Google OIDC & revocable sessions | MERGED | Done | Done | Done (0000–0001) | Done | Manual/local verified | `main` (`638de3d`) | Automated OIDC callback test optional |
| Group creation & dashboard | MERGED | Done | Done | Done | Done | `daily-code.test.ts` | `main` (`638de3d`, `84b5536`, `03f7001`) | — |
| PC-ARCH-02/03 Matrix identity & room provisioning | MERGED | Done | Done | Done (0006) | Done | `synapse-admin.test.ts`, `matrix-provisioning.test.ts`, `synapse-integration.test.ts` | `main` (`84b5536`) | — |
| Scoped Fastify Matrix gateway & network isolation | MERGED | Done | N/A | Uses existing tables | Done (live Synapse) | `authz.test.ts`, `gateway-credential.test.ts`, `matrix-token-crypto.test.ts`, `network-isolation.test.ts`, `synapse-integration.test.ts` | `main` (`84b5536`) | Independent external security review before public beta |
| Device registration, verification & revocation | MERGED | Done | Done (`/devices`) | Done | Done | `device-auth.test.ts` | `main` (`84b5536`) | Cross-signing UIA still pending |
| Daily code generation, validation, rotation & retry worker | MERGED | Done | Done | Done | Done (`worker:once`) | `daily-code.test.ts` | `main` (`84b5536`) | `RESEND_API_KEY` not configured locally (uses `npm run dev:outbox`) |
| Browser `matrix-js-sdk` Rust/WASM E2EE chat (core text) | MERGED | Gateway | Done (`EncryptedChatClient`) | Synapse E2EE | Done (`megolm-history-gate.test.ts`) | `matrix-browser-utils.test.ts`, `megolm-history-gate.test.ts` | `main` (`84b5536`) | Cross-signing UIA & explicit `all_history` key-forwarding UX |
| Member invitations, acceptance & removal + Matrix room sync | MERGED | Done | Done | Done | Done | `invitations.test.ts`, `synapse-admin.test.ts` | `main` (`84b5536`) | — |
| Group settings, role/history/invite revoke, 100-member cap & soft-delete/restore | MERGED | Done | Done (`/groups/[groupId]/settings` + `GroupMembersPanel`) | Uses existing `groups` columns | Done | `group-management.test.ts` | `main` (`03f7001`) | — |
| Inactivity lifecycle (30/45/59-day sweeps + message activity hook) | MERGED | Done (`lifecycle-worker.ts` + gateway hook) | Done (warning banners & locked state) | Uses existing `groups` columns | Wired (live worker sweep pending DB restart) | `inactivity-lifecycle.test.ts` | `main` (`99c4805`) | Run `npm run worker:once` when local PostgreSQL is running |
| Ownership transfer | MERGED | Done (`POST .../ownership-transfer`) | Done (`GroupSettingsForm`) | Atomic `FOR UPDATE` | Done | `group-management.test.ts` | `main` (`1ce661b`) | Emergency operator workflow wording open |
| Account settings, profile edit & account deletion | MERGED | Done (`/api/v1/me/{,profile,delete}`) | Done (`/settings`, `AccountSettingsForm`) | Done | Done | `account.test.ts` | `main` (`bdcc375`) | — |
| Notifications page, preferences & `/security` page | MERGED | Done (`/api/v1/me/notifications`) | Done (`/notifications`, `/security`, `/` links) | Done (`0007_stiff_brood.sql`) | Done | `account.test.ts` | `main` (`bdcc375`, `codex/feature-ci-pipeline`) | Apply `npm run db:migrate` when local PostgreSQL is running |
| Rich messaging UX (replies, reactions, edits, redaction, typing, receipts, presence, local search, content-free notifications) | MERGED | Gateway allowlist | Done (`EncryptedChatClient`) | Synapse E2EE | Done | `matrix-browser-utils.test.ts` | `main` (`0380208`) | Manual two-browser visual check recommended when Synapse/gateway run |
| CI/CD pipeline (lint/typecheck/test/build/audit) | IN_PROGRESS | — | — | — | GitHub Actions | `.github/workflows/ci.yml` | `codex/feature-ci-pipeline` | PR #9 check run pending |

## Verification evidence

- Latest `main` (`0380208`, PR #8), 2026-12-29:
  - `npm run typecheck` — passed
  - `npm run gateway:typecheck` — passed
  - `npm run lint` — passed
  - `npx vitest run --maxWorkers=4` — passed, **14 passed | 2 skipped (16)**, **68 passed | 2 skipped (70)** (live integration suites skipped when `RUN_LOCAL_INTEGRATION` is unset)
  - `npm run build` — passed (Next.js 16.5.3 Turbopack; all 33 routes compiled)
- Prior live integration evidence merged in PR #3 (`84b5536`):
  - `npm run test:integration` — passed live against local PostgreSQL, Synapse 1.167.1, and Fastify gateway (`synapse-integration.test.ts` + `megolm-history-gate.test.ts`)
  - `docker compose -f compose.yaml -f compose.isolated.yaml config` — verified zero host ports on `app-db`, `synapse-db`, and `synapse`, and `synapse` strictly on `matrix_internal`
  - `npm run matrix:setup` & `npm run matrix:bootstrap-admin` — passed locally (Synapse 1.167.1, federation disabled, open registration disabled)

## Open external / follow-up items

- **Local runtime environment (non-code):**
  - Start Docker PostgreSQL and apply `npm run db:migrate` (for additive migration `0007_stiff_brood.sql`).
  - Start `npm run gateway:dev` (port `4100`) and Synapse for live browser chat testing and `npm run worker:once` sweep verification.
  - Replace placeholder `CODE_FINGERPRINT_KEY` in `.env.local` and configure `RESEND_API_KEY` for real email delivery (otherwise daily codes remain encrypted in `email_deliveries` and readable via `npm run dev:outbox`).
- **Phase 5 / pre-public-beta items:**
  - Cross-signing UIA handling (Synapse requires interactive auth for `keys/device_signing/upload`).
  - Explicit `all_history` Megolm key-forwarding workflow UI.
  - Automated OIDC callback test coverage and live two-browser E2EE UI verification pass.
  - Free-tier beta hosting/provider selection (no production SLA on free tiers).
  - Independent external security review of the custom Matrix gateway and selective history controls before public beta.
  - Final operational wording for emergency owner-transfer requests and timezone-change boundaries.
  - Do not deploy publicly or incur paid costs without explicit authorization.
