# System architecture

## Status and design boundary

The user approved a Matrix identity per PrivateCircle group and browser device on 2026-12-28. Each group still has one stable room. This isolates room membership and opaque to-device crypto traffic to one group/device identity. The authorization gateway and per-member history filtering remain security-critical implementation and verification gates; this decision does not yet prove them.

## Proposed components

```mermaid
flowchart LR
  B[Browser: Next.js UI + matrix-js-sdk Rust/WASM crypto] -->|Google session + device identity| A[Next.js application API]
  B -->|Matrix API through authorization gateway only| G[Matrix authorization gateway]
  A --> DB[(Application PostgreSQL)]
  A --> Q[Durable scheduler/outbox]
  Q --> E[Transactional email]
  G --> S[Private Synapse]
  S --> M[(Synapse PostgreSQL)]
  B -->|E2EE keys only via verified Olm device messages| B
```

### Browser

- Next.js App Router, TypeScript strict, Tailwind, shadcn/ui, Lucide are the initial UI proposal.
- Google login starts through a secure server-side OIDC flow.
- Matrix JS SDK runs in the browser and uses its Rust crypto WASM backend. Crypto state is device-local IndexedDB, encrypted using supported SDK storage mechanisms.
- Each `(PrivateCircle user, group)` maps to one Matrix user. Every browser device for that membership gets its own Matrix device and encrypted access token under that same Matrix user. Each browser keeps a separate crypto store per group and must never open the same store through multiple SDK instances at once. This preserves Matrix's standard same-user device-verification flow while the gateway enforces daily access per browser device.
- The browser must not receive Synapse admin tokens or direct homeserver credentials that bypass authorization.

### Application API

- Owns Google identity mapping, profiles, groups, membership, roles, invitations, daily credential verification, delivery metadata, lifecycle states, rate limits, and audit events.
- Uses a separate PostgreSQL database and migrations.
- Does not store Matrix message bodies, decrypted attachments, or device private keys.
- Provides narrowly scoped server-side Synapse administration through a private service identity.

### Matrix authorization gateway (candidate, blocking)

- All Matrix Client-Server API traffic goes through it. Synapse is network-private; browser cannot reach it directly.
- Authenticates a short-lived group-scoped gateway credential mapped to one app user, browser device, and Matrix group/device identity. It checks current membership and daily authorization on every relevant request.
- Decrypts only the matching identity's Matrix access token using an external encryption key; never accepts a browser-supplied Synapse token. Gateway credentials and Matrix tokens have separate audiences and purposes.
- Must cover sync, room state, message/history pagination, sends, to-device messages/key delivery, device/key endpoints, receipts, presence, search, and any alternate event/media endpoints retained in the feature set.
- Must filter room event responses based on owner-granted history permission. The separate group identity isolates opaque Olm to-device messages to one group/device; the gateway still must enforce daily grants and history rules on every route. It may inspect routing metadata and ciphertext envelopes only; it must not decrypt content.
- Must prevent users from extracting a Synapse token from browser storage or accessing Synapse by IP/alternate host. Rate limits and audit records apply.
- This is not a stock Matrix feature. Build only after a prototype demonstrates complete coverage, no bypass, and E2EE-preserving behavior.

### Matrix Synapse

- Self-hosted, no federation, invite-only private rooms, one stable room per group, E2EE enabled before any message.
- Each app user/group membership has one Matrix user identity, with one distinct Matrix device per browser device. App-managed room membership is limited to the associated group.
- Separate PostgreSQL instance/database from app-owned tables.
- No public room directory. Admin API is private and accessible only to a restricted backend identity.
- Daily room membership changes alone do not provide device-specific authorization. Do not treat them as sufficient.

### Jobs and email

- Durable scheduler (pg-boss or equivalent after compatibility review) creates daily credentials, activates them at local midnight, sends code mail, retries delivery, warns for inactivity, and performs deletion/restore transitions.
- Outbox stores only necessary encrypted recoverable code payload for retries, with a separate key managed outside database. Delete plaintext-bearing payload after successful delivery/expiry.
- Code email is sent to owner and active admins. Members receive it manually from those people through another channel.

## Technology selection

| Layer | Proposal | Reason / condition |
|---|---|---|
| Web | Next.js App Router + strict TypeScript | SSR for public pages and server-side APIs; browser-only crypto boundary must be carefully isolated. |
| UI | Tailwind + shadcn/ui + Lucide | Responsive component base; accessibility review required. |
| Auth | Google OAuth 2.0 / OIDC | Matches product; server validates issuer, audience, nonce/state, and verified email. |
| E2EE | matrix-js-sdk + Rust crypto WASM | Official JS SDK documents E2EE via Rust WASM; test browser persistence and recovery. |
| Rooms | Synapse, private/no federation | Mature Matrix server, but custom gateway requirement is not solved by Synapse configuration. |
| App DB | PostgreSQL + Prisma or Drizzle (choose after design spike) | Transactional group/membership lifecycle, constraints, durable job support. |
| Email | Resend proposed | Free plan has quotas; only after deliverability/region/privacy review. Provider is replaceable. |
| Jobs | pg-boss proposed | Keeps durable jobs on PostgreSQL; free-tier database suspend limits must be addressed. |
| Deployment | Docker Compose for reproducible self-hosting | Beta hosting candidate may not support persistent containers at $0. |

## Principal flows

### Daily access

1. At group-local midnight, the prior device/group grant expires. Credential is generated ahead of activation and the previous verifier ceases to authorize.
2. Owner/admin receive daily code email and distribute it manually.
3. Each browser device submits code to app API over TLS. API checks Google session, verified device identity, group membership, current date/timezone, verifier, and attempt limits.
4. On success, app returns a short-lived gateway credential scoped to the app user, browser device, and group's Matrix identity. The gateway rechecks the durable device+group+date grant.
5. The gateway denies all group events/keys to unvalidated devices. It may not remove content already cached locally.

### New member/history grant

1. Owner invites a verified Google email and explicitly chooses history access.
2. Matching account accepts; device verification completes.
3. App and gateway update membership/ACLs.
4. If history is granted, verified clients share only the required encrypted session material through authenticated device-to-device flows; server receives ciphertext only.
5. If history is later revoked, gateway stops future event/key delivery. Keys/content already delivered remain on devices.

## Architecture alternatives and tradeoffs

- **Direct Matrix client:** simpler and supported by SDK, but does not meet strict per-device/per-group gating. Rejected for current requirements.
- **Custom authorization gateway:** preserves Matrix crypto/client protocol but adds a security-critical proxy that must mediate every route. Current candidate; expensive to verify and maintain.
- **One Matrix user per member and group, one Matrix device per browser device:** selected after reviewing device verification. It preserves one room per group, isolates groups, and uses standard same-user Matrix device verification. Each group has separate cross-signing and key-backup state; browser-device access still requires a separate gateway token and grant. History filtering still requires gateway enforcement.
- **App-level UI gate only:** simplest, but permits bypass with an existing Matrix session and is explicitly rejected by the user.

## Deployment topology

Candidate: static/Next web surface + app API + gateway + Synapse + two separate PostgreSQL databases + durable worker + email provider. Private service-to-service network. Only browser-facing TLS endpoints are public. Free-tier beta provider selection remains an open operational gate; do not deploy publicly or incur spend without separate authorization.

## Open technical gates

1. Prove strict per-device ACL across every Matrix route and any alternate clients using the group/device identity mapping.
2. Prove per-member history grant on a single stable room, including encrypted key sharing and later revocation limits.
3. Validate Rust WASM crypto, IndexedDB persistence, browser privacy modes, cross-signing, backup, and recovery.
4. Verify Synapse version, room history semantics, admin APIs, and gateway compatibility at implementation planning time.
5. Validate all free-tier persistence and background-job limitations.

## Official references checked

- [Matrix Client-Server API: room history visibility and encrypted-room behavior](https://spec.matrix.org/latest/client-server-api/)
- [matrix-js-sdk E2EE documentation](https://matrix-org.github.io/matrix-js-sdk/)
- [Synapse Admin API: user/device management](https://element-hq.github.io/synapse/latest/admin_api/user_admin_api.html)
- [Synapse third-party rules callbacks](https://element-hq.github.io/synapse/latest/modules/third_party_rules_callbacks.html)

The Matrix specification defines history visibility at event-send time and notes that a departed member may retain events they could already access. Megolm session keys are distributed to intended devices; membership changes require key/session handling. These facts are why ordinary room membership is not treated as the requested device+group gate.
