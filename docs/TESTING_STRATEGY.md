# Testing strategy

No tests have been run or application dependencies installed during discovery/documentation. Implementation must add automated checks before release.

## Unit tests

- Timezone date boundaries and DST, including Asia/Kolkata and a DST-observing zone.
- CSPRNG format, no same group/date duplicate, verifier parameters, generic failed response.
- Invitation token hash, exact email match, 24-hour expiry, one-time use.
- Role checks, owner invariant, membership cap, history ACL transition.
- Inactivity reference, 30/45/59-day calculation, reset and restore edges.
- Notification payload redaction, audit-field allowlist, no sensitive logs.

## Integration tests

- Google OIDC state/nonce/issuer/audience/verified-email validation.
- App DB transactions and separate Synapse DB boundary.
- Email outbox retries, dedupe, provider outage, no code in logs, encrypted retry payload deletion.
- Durable job idempotency across restarts and repeated execution.
- Gateway decision checks for each Matrix endpoint and device/group grant.
- New-device approval, key backup/recovery, cross-signing, device revocation.
- History grant/no-grant and later revocation with multiple devices.

## E2EE verification

- Instrument browser network and server storage to show plaintext text is encrypted before transit.
- Confirm only approved devices with keys decrypt; unverified device receives no keys.
- Inspect Synapse/app DB/logs/metrics/email/backup for no message plaintext or private keys.
- Verify encrypted state/media is not falsely reported as secure; media feature is out of scope in v1.
- Test stale session, direct Synapse access, reused token, proxy bypass, to-device keys, event pagination, sync, search, and notification payload.
- Require independent review of custom gateway and history-key sharing before beta.

## End-to-end cases

1. Google authentication and logout.
2. Multiple group creation; group create rate limit and 100-member cap.
3. Owner role enforcement; admin cannot alter membership or roles.
4. Daily credential uniqueness per group/date; separate groups do not share codes.
5. Yesterday's code rejection at timezone midnight.
6. Cross-group code rejection.
7. Non-member, invited-only, removed, banned, and deleted group access rejection.
8. Strict device gate: device A success does not authorize device B; direct Matrix API cannot bypass.
9. E2EE before server; no plaintext backend storage.
10. New device verification and lost-device recovery.
11. History no-grant, full-history grant, revocation, and previously received content limitation.
12. Text replies/reactions/edit/delete, typing, presence, receipts, local search, notifications.
13. 30-day warning and idempotent retries.
14. Message after warning resets timer and cancels deletion.
15. Day-45 lock, day-59 permanent deletion, 14-day restore.
16. Manual delete, restore, deletion tombstone and backup retention.
17. Email retry and daily code delivery.
18. Direct API authorization and CSRF/XSS/session revocation.
19. Removed member cannot receive future events on any device.
20. Account deletion leaves past group messages but revokes membership.

## Performance and security

- Load test 100-member rooms, 100 total users, password-entry bursts at timezone boundary, gateway sync traffic, and lifecycle scans.
- Test resource limits in actual free-tier environment; do not extrapolate local performance.
- Run dependency/license audit, SAST, secret scan, CSP check, and manual penetration tests for gateway.
- Clock control is mandatory for lifecycle tests; no waiting 30/45 days in wall clock.

## Release gates

- All critical functional/security tests pass.
- Gateway bypass tests pass and E2EE is independently reviewed.
- Restore and permanent deletion tested from backups.
- Known free-tier reliability limitations shown in beta onboarding/status.
- Production build, type checking, lint, and documented restore drill pass before any production launch.
