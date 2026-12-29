# PrivateCircle

[![CI](https://github.com/ShishirShekhar/privatecircle/actions/workflows/ci.yml/badge.svg)](https://github.com/ShishirShekhar/privatecircle/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

PrivateCircle is a Google-authenticated, end-to-end encrypted (E2EE) group chat web application built on **Next.js**, **PostgreSQL**, a custom scoped **Matrix authorization gateway** (Fastify), and self-hosted **Matrix Synapse** with `matrix-js-sdk` Rust/WASM cryptography.

Each group maintains one continuing encrypted room and a separate daily access password that rotates at midnight in the group's IANA timezone (default `Asia/Kolkata`). Every browser device must validate the current daily password independently before the gateway permits access to that group's room.

> **Beta security notice:** PrivateCircle's custom Matrix authorization gateway and selective history controls have automated unit tests and live local integration proofs, **but have not yet undergone an independent third-party security audit**. Do not rely on it for life-safety or high-risk operational secrecy until an external audit is completed. See [SECURITY.md](SECURITY.md).

## Key features

- **Google OIDC & revocable sessions** — PKCE/state/nonce validation, `HttpOnly` sessions, CSRF same-origin enforcement.
- **Per-device, per-group daily access control** — CSPRNG uppercase Base32 daily codes stored as Argon2id verifiers, rate-limited by user/device/IP, rotated per group timezone, emailed to owners/admins via encrypted outbox (Resend).
- **End-to-end encryption (Megolm / Olm)** — Browser-side `matrix-js-sdk` Rust/WASM crypto isolated per `(group, device)` IndexedDB store, recovery-key encrypted backup & restore, room-scoped JSON Megolm key export/import for authorized `all_history` sharing.
- **Scoped Matrix authorization gateway** — Fail-closed Fastify proxy enforcing JWT scopes, path traversal/encoding defenses, self-only routes, event timestamp filtering for `from_join` members, and zero direct browser-to-Synapse access (`compose.isolated.yaml`).
- **Rich encrypted messaging** — Replies, deduplicated emoji reactions, same-sender edits, redaction with copy warning, typing indicators, read receipts, online/offline presence, local-only decrypted search, and content-free browser notifications.
- **Group governance & lifecycle** — Invitations (24-hour expiry, verified email match), roles (owner/admin/member), 100-member cap, ownership transfer, manual soft-delete with 14-day restore, and 30/45/59-day inactivity lifecycle sweeps.
- **Account & privacy controls** — Profile edits, guarded account deletion, notification preferences, `/security` disclosure page.

## Architecture overview

- **Web app & API:** Next.js 16 (App Router, Turbopack, TypeScript strict, Tailwind v4) + Drizzle ORM + PostgreSQL (`app-db`)
- **Matrix gateway:** Fastify proxy (`services/gateway/`) enforcing per-device, per-group grants without decrypting message bodies
- **Homeserver:** Self-hosted Matrix Synapse (`synapse-db`, federation disabled, open registration disabled, private internal network only)
- **Worker:** Background lifecycle worker (`scripts/run-worker.ts`) handling daily code rotation, email retries, and inactivity sweeps

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SECURITY_AND_ENCRYPTION.md](docs/SECURITY_AND_ENCRYPTION.md), and [docs/OPERATIONS_RUNBOOK.md](docs/OPERATIONS_RUNBOOK.md) for details.

## Run locally

1. Install dependencies (Node.js **22+**):
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and populate unique random values plus your Google OAuth web client ID and secret (and optionally `RESEND_API_KEY` for live email delivery).
3. In Google Cloud, authorize `http://localhost:3000/auth/google/callback` as a redirect URI.
4. Generate local Synapse config, start PostgreSQL and Synapse, and bootstrap the local admin token:
   ```bash
   npm run matrix:setup
   docker compose up -d app-db synapse-db synapse
   npm run matrix:bootstrap-admin
   ```
5. Apply database migrations:
   ```bash
   node --env-file=.env.local ./node_modules/drizzle-kit/bin.cjs migrate
   ```
6. Start the Matrix authorization gateway (`http://localhost:4100`) and web app (`http://localhost:3000`):
   ```bash
   npm run gateway:dev
   npm run dev
   ```
7. Run a background rotation/inactivity/email sweep with `npm run worker:once` (or `npm run worker:dev` continuously).

Without `RESEND_API_KEY`, pending daily code emails remain encrypted in `email_deliveries` and can be inspected locally with `npm run dev:outbox`. Restart `npm run dev` and `npm run gateway:dev` after editing `.env.local`.

## Verification commands

- `npm run lint` — ESLint checks
- `npm run typecheck` — Next.js TypeScript strict check
- `npm run gateway:typecheck` — Fastify gateway TypeScript strict check
- `npx vitest run --maxWorkers=4` — unit, OIDC, CSRF, migration integrity, and security boundary tests
- `npm run test:integration` — live PostgreSQL + Synapse + gateway + Rust/WASM Megolm integration tests
- `npm run build` — production Next.js build
- `npm audit --audit-level=high` — dependency security audit

## Documentation

- [Documentation Index](docs/DOCUMENTATION_INDEX.md)
- [Implementation Status Ledger](docs/IMPLEMENTATION_STATUS.md)
- [Operations Runbook](docs/OPERATIONS_RUNBOOK.md)
- [Security & Encryption](docs/SECURITY_AND_ENCRYPTION.md)
- [Threat Model](docs/THREAT_MODEL.md)
- [Infrastructure & Deployment](docs/INFRASTRUCTURE_AND_DEPLOYMENT.md)

## Contributing & community

- [Contributing Guide](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)

## License

Licensed under the [Apache License 2.0](LICENSE).
