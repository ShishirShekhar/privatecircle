# Threat model

## Scope and assumptions

Assets: message confidentiality/integrity, group membership, daily access codes, device identities/private keys, recovery keys, account sessions, group lifecycle, email delivery, and operational availability. Threat actors include malicious members, removed members, compromised Google accounts, compromised owner/admin mailboxes, stolen devices, abusive new accounts, malicious network actors, compromised dependencies, and service operators.

Assumptions: TLS is used; Google OIDC is trusted for authentication; browser/device OS may be compromised; users can copy content they can read; Matrix/Synapse and gateway are honest-but-curious for message content but must enforce authorization; no encryption can prevent an authorized recipient taking screenshots or exporting plaintext.

## Trust boundaries

1. Browser/device crypto store ↔ PrivateCircle application API.
2. Browser Matrix SDK ↔ authorization gateway ↔ Synapse.
3. Application API ↔ app PostgreSQL and scheduler.
4. Email outbox ↔ Resend/provider ↔ owner/admin inbox.
5. Operator access ↔ production metadata/admin endpoints.
6. Free-tier provider ↔ app availability and backups.

## Threats and mitigations

| Threat | Impact | Required mitigation / residual risk |
|---|---|---|
| Google account stolen | Account/session takeover | OAuth validation, secure sessions, device verification, alerts, revocation. A stolen already-authorized device remains high risk. |
| Member email compromised | Attacker sees Google account mail but not manually shared daily code | Separate manual distribution helps only if attacker lacks code and no authorized device. |
| Owner/admin email compromised | Attacker sees daily code | Owner/admin inbox is explicitly trusted. Reduce risk with Google account security and device verification; this design does not protect the code from that inbox. |
| Code brute force | Unauthorized device access | High-entropy code, Argon2id verifier, user/device/IP/group limits, generic errors, alerting. |
| Code shared beyond group | Unauthorized member attempts access | Validate membership and verified device; code never overrides owner membership. Cannot prevent an eligible user from forwarding it. |
| Direct Synapse API bypass | Daily gate ineffective | Synapse private; gateway is sole public path; no browser Synapse tokens; test every route and DNS/IP path. Blocking test gate. |
| Device A unlocks account and Device B reads | Per-device requirement violated | Gateway binds authorization to device and room, filters every response/to-device key route. Blocking test gate. |
| Selective history leaks | New member decrypts prior content without grant | Per-user event/key ACL, no room-wide auto-sharing; adversarial tests. Standard Matrix settings insufficient. Blocking gate. |
| Removed member retains downloaded content | Past sensitive data remains | Document unavoidable limit; revoke future access and rotate relevant sessions. No remote erasure claim. |
| Operator abuses emergency transfer | Group ownership takeover | Two-person review recommended, audit trail, notify members/old owner where possible, no key access; user selected case-by-case operator verification, so governance remains a trust risk. |
| Server operator reads messages | Privacy breach | E2EE and client-only keys; verify no server decrypt path. Metadata remains visible. |
| Malicious dependency/XSS | Browser crypto/key theft | Strict CSP, dependency pin/audit, no unsafe script, minimal third-party JS, release review. XSS can defeat client E2EE. |
| Job failure or timezone bug | Wrong/late code, unauthorized old access, missed deletion | Durable idempotent jobs, UTC instants derived from IANA timezone, clock-controlled tests, reconciliation sweeps, alerts. |
| Email outbox leak | Daily code exposed | Application-encrypt outbox payload, limit lifetime/access, no logs, key outside DB. Email provider and owner/admin inbox still see plaintext. |
| Free-tier suspension/data loss | Messages/metadata inaccessible or lost | Beta label, provider limits, encrypted backups and restore tests; no SLA. Paid infrastructure needed for production reliability. |
| Backup restores deleted group | Deleted data reappears | Tombstones replayed on restore; deletion manifests; validate purge window (<=30 days). |
| Invitation spam/group abuse | Email/compute exhaustion | Basic create/invite rate limits, verified Google email, expiry, 100-member cap. Reporting/moderation remains out of scope. |

## Required adversarial scenarios

- Use a valid code from removed user, expired date, another group, another timezone, unverified device, and a second device that did not enter code.
- Call Synapse directly by URL/IP with old token and try sync/history/key endpoints.
- Change SDK endpoints, replay gateway credentials, refresh stale tokens, use `/messages`, `/events`, `/sync`, to-device and receipts endpoints.
- Join a room with no history permission; inspect server event response and key requests; then revoke an existing history grant.
- Remove user/device while connected and while offline; reconnect with stale cache/backup.
- Compromise owner/admin email versus regular member email to verify trust-boundary language.
- Replay deletion jobs, restore backups after deletion, delay worker across midnight, and change timezone near boundary.
