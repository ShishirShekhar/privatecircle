# Security and encryption

## Security objectives

1. Message bodies are encrypted on a user's device before leaving the browser.
2. Application API, gateway, Synapse, database, email provider, backups, and operators do not receive message decryption keys.
3. Every device must pass that group's current daily code before any Matrix event/key content for the group is available to it.
4. Owner-controlled membership overrides the code; removed members cannot fetch future content.
5. Device verification and recovery prevent a fresh device from silently receiving keys.

## Critical architecture condition

The user selected one Matrix user per PrivateCircle member/group and a distinct Matrix device per browser device. This isolates membership and opaque Olm to-device traffic by group while preserving Matrix's standard same-user device verification. Room `history_visibility` remains room-wide and evaluated for each event when sent, so the gateway must filter responses using the per-member history grant. This remains a blocking verification gate. Do not label the product E2EE or ship the daily gate unless direct Synapse access, alternate APIs, stale credentials, sync, history, and to-device key paths are all tested.

## Cryptography proposal

- Browser uses matrix-js-sdk with its Rust `matrix-sdk-crypto` WebAssembly implementation.
- Matrix encrypted room messages use Megolm; device-to-device key and verification messages use Olm as defined by Matrix.
- No proprietary cryptography. Use cross-signing, device verification, secret storage, and encrypted key backup supported by reviewed SDK behavior.
- Crypto initialization must complete before chat content is rendered. App state shows `not initialized`, `initializing`, `ready/verified`, or `recovery required`.
- IndexedDB crypto store is per device and protected using supported SDK storage protection. Handle browser data eviction/private mode explicitly.

## Daily password

- Generate with a cryptographically secure RNG. Proposed entropy: at least 80 bits (for example, 16 Base32 symbols, excluding ambiguous characters if required). Final length is fixed in review after usability/attempt-limit analysis.
- Unique to group and local calendar date. Enforce no same raw credential across group/date by collision check using a keyed fingerprint; regenerate on collision.
- Store Argon2id verifier with per-record salt and reviewed parameters. Never log submitted code.
- Credential expires at local midnight. Gateway grant uses `(group, device, credential date)` and expires at same instant. Changing timezone takes effect at a defined next boundary to avoid ambiguity; proposed rule is apply immediately after owner change with an audit entry and a fresh credential schedule.
- Server must recover the raw code only for owner/admin email retry. Use an application-encrypted, short-lived outbox with key outside database; delete on success/expiry. Do not expose codes through general browser APIs.
- Since owners/admins receive code in email, their mailboxes are trusted. Member distribution is manual through a separate channel selected by the group.
- Daily code protects access from someone with Google access but without the separately shared code only if that attacker is not an owner/admin and cannot reuse an authorized device/session. It does not revoke previously downloaded material.

## Device verification and key lifecycle

1. First browser device creates one Matrix user identity per active group membership, then initializes its Matrix device and isolated crypto store for each group.
2. New device is held out of group key delivery until an existing verified device approves it or the user completes recovery-key flow.
3. Group room key sharing uses Olm within the group's Matrix user identity. Devices in other groups have different Matrix users and crypto stores. Gateway checks the device+group daily grant and history authorization on all routes.
4. A lost device is revoked and its gateway grants invalidated. Keys already extracted from it cannot be erased.
5. If all devices/recovery key are lost, user can rejoin current/future group after owner approval, but past sessions may be unavailable.

## History access

- Owner's required per-member choice is explicit at addition: `from_join` or `all_history`.
- A `from_join` identity may fetch/decrypt only events from after join. An `all_history` identity may receive all prior encrypted events/keys available to that identity. Gateway filtering must enforce event retrieval separately from key availability.
- Owner may change future authorization. Revocation blocks future retrieval/key release but cannot undo delivered keys, cached events, screenshots, or exports.
- Matrix standard room history settings do not implement this per-member choice. The custom design must prove event filtering plus selective key release, including session boundaries and encrypted backups. No silent fallback to a room-wide shared-history setting.

## Access and sessions

- Google OAuth establishes PrivateCircle identity; app session is HttpOnly, Secure, SameSite, rotated, revocable, and bound to a registered device.
- OAuth state, nonce, issuer, audience, signature, expiry, and verified email are validated server-side.
- Group permission checks happen in API and gateway; frontend state is never authoritative.
- Browser-held Matrix gateway credentials are short-lived and group/device scoped. The corresponding Matrix access token is encrypted at rest using an external AES-256-GCM key and is only attached by the gateway to the matching upstream request.
- Cross-signing and room-key backup are scoped to each Matrix user identity (one per membership/group). Devices for the same membership can use Matrix's same-user verification flow; different groups remain cryptographically separate.
- Synapse admin credentials are restricted to a private backend. Federation is disabled. No public room directory.
- CSRF, XSS, clickjacking, dependency supply-chain, SSRF, upload risks (no uploads in v1), and abuse controls are included in review.

## Metadata

The server/provider may see Google user identity mapping, email/profile metadata, device IDs and names, IPs, group/room membership, timestamps, sender, message event sizes/types, online status, typing, receipts, and delivery status. Message bodies and keys remain encrypted. Presence and receipts are always on by product choice. No message content in logs, analytics, email, or notifications.

## E2EE verification gates

- Capture network traffic and confirm no plaintext body/key leaves browser.
- Inspect app DB, Synapse DB, caches, logs, backup, metrics, and email payloads for no plaintext message content/keys.
- Verify outgoing message encryption before send and recipient decryption only on approved devices.
- Test history grant and no-grant with hostile direct API requests, restored sessions, and multiple devices.
- Test token revocation, day transition, delayed scheduler, gateway outage, and reconnect behavior.
- Independent security review of gateway and key-sharing behavior before any public beta.

## Official references checked

- [Matrix Client-Server API](https://spec.matrix.org/latest/client-server-api/) — room history visibility, room keys, encrypted-room behavior.
- [Matrix Megolm specification](https://spec.matrix.org/unstable/olm-megolm/megolm/) — group session sharing and ratchet behavior.
- [matrix-js-sdk](https://matrix-org.github.io/matrix-js-sdk/) — Rust/WASM crypto initialization and browser IndexedDB crypto store.
- [Synapse user/device Admin API](https://element-hq.github.io/synapse/latest/admin_api/user_admin_api.html) — device deletion invalidates its access token; this alone does not implement per-group device authorization.
