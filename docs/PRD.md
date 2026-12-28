# Product requirements document

## Vision and goals

PrivateCircle provides private group conversations for people who want Google sign-in, owner-controlled membership, a new group-specific access code each day, and end-to-end encrypted messages. The code is delivered to trusted group leaders, who distribute it to members over a separate channel. A device must pass the daily check before accessing a group.

Goals:

1. Keep message contents and encryption keys unavailable to application and Matrix servers.
2. Enforce owner membership decisions independently from the shared daily code.
3. Require a separate daily check for each device and each group.
4. Make group lifecycle and deletion behavior understandable and recoverable.
5. Deliver a small free-tier beta for about 100 total users in India, with limits stated clearly.

## Users and personas

- **Member:** signs in with Google, accepts an invitation, verifies a device, enters each group's current code daily, and chats.
- **Owner:** creates a group, controls membership and roles, chooses history access for each new member, configures timezone, and can delete/restore the group.
- **Admin:** participates in chat and receives the daily password email for manual distribution. Admins do not manage roles unless the owner grants a future approved capability.
- **Platform operator/security admin:** operates the service and may perform a case-by-case emergency owner transfer. This role does not receive E2EE keys.

## Functional requirements

### Accounts and devices

- Sign in using Google OAuth/OIDC only; no PrivateCircle password account.
- Create/retrieve an application profile with verified Google email, display name, and Google profile photo.
- An invitation is valid only for the invited verified Google email and expires 24 hours after issue.
- Support multiple browser devices. Each user/group membership has one Matrix user identity with a distinct Matrix device per browser device; each group still has one room and each browser keeps an isolated crypto store per group.
- Require approval from an existing verified device or recovery-key setup before a new device can receive group keys.
- Provide device list, rename, revoke, logout, and security alerts.
- A member who loses all devices and recovery key can rejoin current/future group activity only after owner approval; prior history may be unavailable.

### Groups and membership

- Any registered Google user can create groups. Groups support at most 100 members.
- Group fields: ID, name, description, avatar choice, owner, admins, members, IANA timezone, creation/activity timestamps, and lifecycle state.
- Every group maps to one stable private Matrix room. No public discovery and no federation.
- Owner can add/remove members, promote/demote admins, edit settings, invite by email, delete/restore, and transfer ownership.
- Only owner can transfer ownership during normal operation. A platform operator/security admin may transfer ownership through a verified emergency process.
- Removed members cannot access future group content. They can retain anything already downloaded/decrypted.
- Owner explicitly chooses at invitation time whether a new member receives all prior history. Owner can change that permission, but already delivered data/keys cannot be recalled.
- Basic account/IP rate limits apply to group creation and invitation mail.

### Daily group access

- Generate a different cryptographically random credential for each group/date; human format is grouped uppercase Base32.
- Credential validity ends at midnight in the group timezone. Day boundary is calendar-based, not rolling 24 hours.
- Each device must submit the current group code separately. A pass for one group does not authorize another group.
- Successful check grants that device access to that group until its next local day boundary, unless it is removed earlier.
- Code is emailed only to the owner and active admins; they manually send it to members over a separate channel.
- Code is not a key, not logged, not returned by ordinary browser APIs, and stored only as an Argon2id verifier except in a short-lived encrypted mail outbox needed for retry.
- Failed attempts are rate-limited across device/account, IP, and group. Membership/ban decisions override code validation.

### Messaging

- Real-time encrypted text messages, replies, reactions, edits, own-message deletion, timestamps, profiles, and chronological history.
- Typing indicators, online/offline presence, delivery state, read receipts, local decrypted-message search, browser notifications, and unread indicators.
- Presence and receipts are always enabled. Notifications must never include message content.
- No chat attachments in first release. Google profile photos and built-in group avatar choices only.
- The UI must never claim encryption before the selected crypto implementation has initialized and established the device state.

### Group lifecycle

- Activity is a user-generated message. Text messages count; typing, presence, receipts, password emails, and system events do not.
- Groups without messages use creation time as their activity reference.
- At day 30 idle, notify owner and admins.
- At day 45 idle, block new group access and start a 14-day restore window.
- Any user message before deletion starts resets inactivity; a message cannot be sent by a suspended/deleted group member/device.
- Permanent deletion at day 59 if not restored. Remove Matrix room data, app metadata, memberships, code records, and jobs. Backup copies expire within 30 days of deletion start.
- Owner-triggered deletion also cuts access immediately and can be restored by owner for 14 days.

## User stories and acceptance criteria

1. **Google account access:** As a user, I can sign in with Google. Acceptance: OAuth state is checked; no local password is created; verified email is persisted.
2. **Invitation:** As an owner, I can invite a Google email. Acceptance: matching verified email only; 24-hour expiry; used/expired invitation cannot join.
3. **Group creation:** As a Google user, I can create a group. Acceptance: server enforces rate limit and 100-member cap; creator becomes owner.
4. **Daily gate:** As a member, I enter today's code on each device. Acceptance: wrong, expired, cross-group, removed-member, or banned-member attempt fails; only validated device can access room content.
5. **Device security:** As a user, I verify a new device. Acceptance: unverified device receives no history/message keys; recovery path is tested; status is visible.
6. **History choice:** As an owner, I choose history access per invite. Acceptance: without grant the new member cannot decrypt or retrieve prior history; with grant they can retrieve all history; later revocation prevents future retrieval but does not erase local copies.
7. **E2EE:** As a member, I send a message. Acceptance: browser encrypts before network; server stores only ciphertext; no server API/log/analytics has plaintext or keys.
8. **Removal:** As an owner, I remove a member. Acceptance: server-side access is revoked for all devices and future events; previously downloaded copies are explicitly outside remote control.
9. **Inactivity:** As an owner, I receive warning and deletion notices. Acceptance: day 30 warning; message activity resets; day 45 access lock; restore through day 59; permanent deletion then.
10. **Notifications:** As a member, I receive unread/browser notifications. Acceptance: no message body or attachment content appears in push payloads.
11. **Account deletion:** As a non-owner, I delete my account. Acceptance: removal from groups and session/device revocation; messages already sent remain in group history.

## Out of scope for first release

- Native iOS/Android apps.
- Chat images or file attachments.
- Server-side plaintext search or message analytics.
- Public rooms, federation, phone-number login, local password auth.
- Automated WhatsApp/Signal/SMS code delivery; owners/admins share manually.
- Reporting/moderation workflows (basic anti-abuse rate limits remain required).
- Paid production hosting until separately approved.

## Non-functional requirements

- Security: E2EE, server authorization, no direct Matrix bypass, secure sessions, CSRF/XSS controls, input validation, rate limits, restrictive headers, secrets isolation, audit records.
- Privacy: server sees stated operational metadata; message body/keys stay client-side. No content in logs, analytics, or notification payloads.
- Availability: best-effort free-tier beta only; no SLA. Service may sleep, hit quotas, or suspend. Data-loss risks must be disclosed.
- Accessibility: keyboard operable, reduced-motion option, screen-reader labels, contrast and focus states.
- Performance: responsive chat for groups up to 100 members; performance targets are set after free-tier provider selection and measured in tests.
- Recoverability: export/restore procedures documented; deleted data expiration target 30 days after deletion starts.
