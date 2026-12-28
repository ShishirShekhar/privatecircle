# Development roadmap

## First-release gate

- Add automated test cases for each feature and its authorization, failure, and acceptance behavior as the feature is implemented.
- Before the first release, establish CI/CD to run lint, typecheck, all test cases, production build, dependency/security checks, and migration validation. Release/deployment actions still require explicit authorization.

## Phase 0 — Discovery (complete)

Capture user requirements, resolve product questions, inspect repository read-only. No code/dependencies created.

## Phase 1 — Documentation review (current)

Deliver this documentation package. User reviews product, architecture, database, API, security, UI, lifecycle, tests, free-tier constraints, and risks. Incorporate revisions before any implementation approval.

## Phase 2 — Feasibility spike after explicit implementation approval

**Gate A: custom Matrix authorization and history**

- Build a disposable prototype only after `APPROVE IMPLEMENTATION`.
- Enumerate all routes used by matrix-js-sdk and prove per-device/per-group gating for sync, history, sends, key sharing, receipts, presence, and clients.
- Prove selective history key delivery and document unavoidable residuals.
- Verify Synapse has no direct public route and no credentials bypass.
- Run E2EE tests and external review. Failure means stop and ask user to change requirements or accept blocker.

**Gate B: free beta infrastructure**

- Select providers that meet strict $0 budget, persistence, backup retention, email delivery, India/data requirements.
- Test restart/restore/quotas and declare limits. If no provider meets minimum data integrity, stop before launch.

## Phase 3 — Core foundations

- Repository/app setup, strict TypeScript, CI, security headers, configuration validation.
- Separate databases, schema, migrations, durable jobs, audit framework.
- Google OIDC, secure sessions, user profile, device management.

## Phase 4 — Groups and lifecycle

- Group create/roles/membership/invitations/history choice.
- Daily code generation, verification, throttles, email outbox.
- Inactivity warning, restore, permanent deletion, backup tombstones.

## Phase 5 — E2EE and chat

- Rust/WASM crypto integration, cross-signing, recovery, verified devices.
- Gateway integration and room setup.
- Text, replies, reactions, editing/deletion, presence, receipts, local search, notifications.
- No attachments in this release.

## Phase 6 — Verification and beta

- Functional, E2EE, security, performance, recovery, and clock-controlled tests.
- Penetration review of gateway and emergency ownership flow.
- Production build and docs synchronized.
- User separately authorizes any public deployment or paid cost.

## Risks

1. Custom gateway can be incomplete and permit API bypass.
2. Selective history may require custom key-release behavior that is hard to audit.
3. Browser XSS compromises E2EE.
4. Browser storage eviction can lose device keys.
5. Free-tier services may suspend, expire, or lose persistent data.
6. Daily email and manual distribution can be delayed; members may temporarily lose access.
7. Emergency operator ownership transfer is a privileged trust path.
8. Always-on presence/read receipts reveal member activity.

## Completion criteria

Completion means all approved PRD behaviors work, encryption and gateway controls are verified, lifecycle and restores are tested, documented free-tier limits are explicit, and the app passes tests/type/lint/build checks. E2EE/gateway or recovery failure is a blocker, not an invitation to downgrade silently.
