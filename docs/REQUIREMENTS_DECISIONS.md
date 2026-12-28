# Requirements and decisions

Status: discovery and documentation review complete; implementation approved. Architecture decision PC-ARCH-01 was approved on 2026-12-28.

## Confirmed product decisions

| Area | Decision |
|---|---|
| Product | Private, Google-authenticated group chat with E2EE. |
| Platforms | Responsive web only at launch. |
| Registration | Any Google account may register and create groups. |
| Scale | About 100 total users in year one; 100-member maximum per group. |
| Invitations | Invite by Google email; verified signed-in email must match; invitation expires after 24 hours. |
| Group conversation | One continuing room per group, not a new room per day. |
| Daily passwords | Distinct per group and calendar date; CSPRNG; grouped uppercase Base32; expires at local midnight in the group's IANA timezone; default Asia/Kolkata. Password is an access credential, never an encryption key. |
| Daily access | Every device must validate the current code separately. A device that has not validated must be technically blocked from that group's room content. |
| Password delivery | Email the actual code to owner and active admins. They share it manually with members through another channel. Owner/admin email is trusted for code delivery. No external messenger integration requested. |
| Membership | Owner controls members, admins, settings, invitations, and normal ownership transfer. Valid code never overrides membership or removal. |
| History | At add time, owner explicitly selects whether the new member can see all prior group history. Owner may change the permission later. Already delivered events/keys cannot be recalled. |
| Removal | Removed member loses future access to that group. Previously downloaded/decrypted history cannot be erased. |
| Devices | New devices require existing-device verification or recovery-key flow. If all devices and recovery key are lost, user may rejoin current/future activity after owner approval, but old history may be unrecoverable. |
| Matrix identity scope | One Matrix user per PrivateCircle member and group, with a separate Matrix device per browser device; one stable room per group. Group identity mapping is server-managed. |
| Ownership | Only owner transfers ownership normally. A platform operator/security admin may perform case-by-case emergency transfer after verifying evidence. |
| Messaging | Full listed message features in first release; presence and read receipts always enabled. |
| Files | No chat attachments in first release. Use Google profile photos and built-in group avatars; no avatar upload. |
| Inactivity | At 30 days without user messages, warn owner/admins. At 45 days, disable access and begin deletion. Restore window is 14 days, so permanent deletion occurs at day 59 if not restored. |
| Manual deletion | Owner confirms; access shuts off immediately; recoverable for 14 days. |
| Backup retention | Deleted data must be removed from backups within 30 days after deletion starts. |
| Anti-abuse | Open creation; basic rate limits for group creation and invitations; no reporting/moderation feature required. Password attempts remain rate-limited by account, IP, and group. |
| Metadata | Server may see account/device IDs, group membership, sender, timestamps, IPs, and delivery/read events. Message body remains E2EE. Federation is disabled. |
| Cost | Strict $0/month, free tiers only. Target is a best-effort beta; production reliability and recovery are not promised on free tiers. |

## Technical recommendations captured

- Keep application data and Synapse's internal database separate.
- Keep Synapse private and federation disabled; never expose Synapse admin credentials to browsers.
- Use the official Matrix JavaScript SDK with its Rust/WASM cryptographic implementation, subject to compatibility and security review.
- Use a durable scheduler and idempotent jobs; retain audit records without secrets or message plaintext.
- Treat the authorization gateway and selective historical key release as a security-critical custom component, not standard Matrix behavior.
- Do not show an encrypted status until the browser's crypto initialization and device verification state are established.
- Use minimum anti-abuse rate limits even though reporting/moderation is out of scope.

## Open gates for review

1. **Matrix authorization feasibility (blocking):** prove the selected group/device identity mapping plus gateway can enforce access at all Client-Server API paths, including sync, room history, event sends, presence/receipts, and to-device delivery, with no direct Synapse bypass. It must not decrypt event bodies.
2. **Selective history feasibility (blocking):** prove the owner can grant/revoke all-history access per member without the room-wide default leaking encrypted history keys. Matrix's standard history visibility is room-wide and evaluated when each event is sent; changing it later is not retroactive. Existing keys cannot be revoked from devices.
3. **E2EE verification (blocking):** prove encryption occurs in the browser before network transit, and that key backup/recovery, cross-signing, multi-device verification, and lost-device behavior work with the chosen gateway.
4. **Free-tier operations:** select exact providers and verify persistent storage, scheduled jobs, database limits, service sleeping, email quotas, backup export, data residency, and terms. If free tiers cannot satisfy a beta's minimum data integrity, disclose or stop.
5. **Recovery policy details:** platform operator verifies emergency ownership-transfer evidence case by case; the review process and audit record need final operational definition.
6. **Timezone changes:** define exactly when an owner change to a group's timezone takes effect and how it affects the current credential's expiry. A safe proposal is to schedule the new timezone from the next local-day boundary.

## Assumptions to challenge during review

- “A daily password” is not a cryptographic key and does not erase previously received content.
- The owner/admin mailbox is part of the trusted boundary because it receives the actual daily code.
- The custom gateway may need to proxy all Matrix traffic and maintain device/group authorization state; this is materially different from direct matrix-js-sdk-to-Synapse traffic.
- At 45 days, deletion begins but is not permanent until the 14-day restore window ends. Backups may retain deleted ciphertext/metadata up to 30 days after deletion starts.

## Approved architecture decision

**PC-ARCH-01 — Group/device-scoped Matrix identities (2026-12-28), superseded by PC-ARCH-03:** The first choice used a separate Matrix user per browser device. Review found that this would require custom cross-user verification and recovery flows.

**PC-ARCH-02 — Per-identity upstream credentials (2026-12-28):** Store a distinct Matrix access token for each group/device identity, encrypted at rest with AES-256-GCM and a key kept outside PostgreSQL. The browser receives only a short-lived gateway credential scoped to that identity. This narrows credential exposure to one identity and requires key management and rotation.

**PC-ARCH-03 — One Matrix user per member/group (2026-12-28):** Use one Matrix user identity per PrivateCircle membership and one distinct Matrix device per browser device. Preserve one room per group and separate gateway credentials/tokens per browser device. This supports Matrix's standard same-user device verification while retaining group isolation and per-device daily gating. The user approved this revision after reviewing the cross-signing tradeoff.
