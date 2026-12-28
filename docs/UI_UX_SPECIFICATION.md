# UI/UX specification

## Principles

Minimal, calm, privacy-focused interface; responsive on mobile/desktop; light/dark themes; accessible keyboard/screen-reader behavior; reduced motion. Security states use precise language. Never show “encrypted” until crypto initialization and device status are ready.

## Sitemap

```mermaid
flowchart TD
  L[Landing] --> G[Google sign in]
  G --> O[Onboarding]
  O --> D[Dashboard]
  D --> C[Create group]
  D --> I[Accept invitation]
  D --> P[Group password gate]
  P --> H[Group chat]
  H --> S[Group settings]
  S --> M[Members and admins]
  S --> X[History access]
  H --> DEV[Devices and encryption]
  D --> N[Notifications]
  D --> U[User settings]
  D --> E[Expired/deleted state]
  L --> SEC[Security information]
```

## Pages and components

1. **Landing:** product summary, E2EE qualification, Google sign-in CTA, security information link.
2. **Google login:** loading, OAuth failure, cancelled, blocked, and retry states.
3. **Onboarding:** profile from Google; display name edit; device setup; recovery-key instructions; verification status.
4. **Dashboard:** group list, unread count, owner/admin badges, access-required state, timezone/date, create group for any Google user, invite acceptance.
5. **Create group:** name/description, built-in avatar choice, timezone picker with Asia/Kolkata default, owner confirmation.
6. **Member management:** invite verified email, pending invitation 24h countdown, role management, remove confirmation, member cap display.
7. **Admin management:** owner-only promote/demote, daily code email status, no admin permission to manage roles.
8. **Daily access:** group name, local date, expiry time, code field, attempts status, separate-device explanation, expired/wrong code states.
9. **Chat:** one continuous chronological timeline, encrypted status, member list, message composer, replies/reactions/edit/delete, typing/presence/receipt indicators.
10. **Settings:** profile, theme, notifications, logout/account deletion.
11. **Devices/encryption:** device names, verified/unverified, last seen, approve/revoke, cross-signing, recovery key setup/backup status, warnings.
12. **Notifications:** event list; no message previews. Read/unread state and preferences.
13. **Expired/deleted group:** locked at deletion start, restore countdown, permanently deleted state.
14. **Security information:** clear metadata disclosure, daily password limitations, E2EE explanation, lost-device and deletion limits.

## User journeys

### First sign-in

Landing → Google OAuth → verified account/profile → device crypto initialization → recovery setup → dashboard. Chat stays unavailable until encryption initialization and device trust succeed.

### Join and use group

Owner invites verified email and selects history permission → invitee signs in with matching email within 24 hours → device verification/recovery completes → per-device daily code entry → gateway authorization → room decrypts locally. At local midnight the gate reappears on that device.

### Add a device

User signs in on new browser → device appears as pending → existing verified device approves or recovery key is supplied → crypto setup → current daily code for each group → gateway unlocks device/group individually.

### Remove a member

Owner selects member → clear explanation that already downloaded material cannot be recalled → confirmation → app membership and gateway grants revoked → Matrix future access blocked → audit event.

### Inactivity deletion

At 30 days, owner/admin see warning and 15-day countdown → any user message cancels warning → at 45 days access becomes locked with 14-day restore option → at day 59 permanent deletion state.

## Required states

- Password required / validating / accepted / expired / invalid / rate-limited.
- Encryption initializing / ready / failed / recovery needed.
- Device verified / pending / revoked / unknown.
- Invitation pending / accepted / expired / revoked / email mismatch.
- Group warning / deletion scheduled / restore window / deleted.
- Offline, retrying, server unavailable, email delayed, and job status unknown.

## Interaction details

- Explicitly show group timezone and next rotation time; support DST transitions from IANA rules.
- Password field does not retain code in browser storage or error telemetry. Offer paste and grouped input.
- Presence/read receipts always on; disclose during onboarding and in security information. No setting to disable in first release.
- Message notifications contain “New activity in [group]” only, never body text.
- Deleting/editing own message includes a notice that recipients may already have copied or decrypted it.
- Group restore explains that backups may take time to fully reconcile and messages sent while locked are unavailable.

## Responsive behavior

- Desktop: group rail, conversation column, optional details drawer.
- Mobile: single-pane group list/chat, full-screen member/settings sheets, large tap targets, safe-area handling.
- Chat composer and error states remain visible above mobile keyboard. No hover-only actions.
