# API specification

## Conventions

- JSON REST under `/api/v1`; HTTPS only; secure HttpOnly SameSite session cookie; CSRF tokens for state-changing browser requests.
- Google OIDC is the only user authentication provider. Every endpoint rechecks server-side identity, account status, membership, and role.
- The browser never receives Synapse admin credentials or an unfiltered homeserver token. All Matrix client requests use the custom authorization gateway.
- Request IDs are returned and logged. Logs exclude codes, message bodies, tokens, keys, and OAuth secrets.
- Rate limits return `429` with `Retry-After`; validation errors use stable codes.

## Endpoint inventory

| Method/path | Purpose | Auth and authorization |
|---|---|---|
| `GET /auth/google/start` | Begin OIDC | Anonymous; fresh state/nonce. |
| `GET /auth/google/callback` | Validate code/state/nonce, create session | OIDC callback only. |
| `POST /auth/logout` | End current app session/device | Authenticated. |
| `GET /me` | Profile and device summary | Authenticated user. |
| `PATCH /me/profile` | Update display name | Authenticated user; validated text. |
| `DELETE /me` | Delete non-owner account or initiate owner checks | Authenticated; owner must transfer all owned groups first. |
| `GET /me/devices` | List devices and verification state | Authenticated user. |
| `POST /me/devices/:id/verify` | Complete device approval/recovery flow | Existing verified device or recovery proof. |
| `DELETE /me/devices/:id` | Revoke device | Re-auth and confirmation; audit. |
| `GET /groups` | List groups visible to user | Authenticated; active membership only. |
| `POST /groups` | Create group | Authenticated Google user; basic rate limit; creator becomes owner. |
| `GET /groups/:groupId` | Group details and current gate status | Current membership; no room events. |
| `PATCH /groups/:groupId` | Update name/description/timezone/avatar choice | Owner only. |
| `DELETE /groups/:groupId` | Start owner deletion and 14-day recovery | Owner only, explicit confirmation and step-up auth. |
| `POST /groups/:groupId/restore` | Restore during recovery window | Original owner only, unless emergency transferred. |
| `POST /groups/:groupId/members/invitations` | Invite email and history choice | Owner only; 24-hour expiry; rate limit. |
| `POST /invitations/:token/accept` | Accept matching invitation | Google session email must match invited address. |
| `DELETE /groups/:groupId/invitations/:id` | Revoke invitation | Owner only. |
| `PATCH /groups/:groupId/members/:userId` | Promote/demote or change history permission | Owner only; history grants are audited. |
| `DELETE /groups/:groupId/members/:userId` | Remove member | Owner only; immediate ACL revoke. |
| `POST /groups/:groupId/ownership-transfer` | Normal owner transfer | Current owner only; target active member/admin; step-up and confirmation. |
| `POST /groups/:groupId/daily-access/validate` | Validate current code for this device | Google session + verified device + group membership; code not logged or echoed. |
| `GET /groups/:groupId/daily-access/status` | Return `required/valid/expired` for current device | Authenticated; no code returned. |
| `POST /groups/:groupId/security/emergency-transfer` | Submit emergency claim | Existing member/admin; operator workflow; not immediate transfer. |
| `POST /groups/:groupId/messages/activity` | Report user message activity after accepted Matrix send | Gateway-signed event receipt only; idempotent. |

## Matrix gateway contract

The gateway must expose the compatible subset of Matrix Client-Server API used by the SDK, including sync, room state, event send, event history, to-device key messages, verification, device listing, receipts, presence, and typing. It binds each short-lived gateway credential to one app user, browser device, group, and corresponding Matrix user/device identity, then applies membership, daily grant, and history permission before forwarding or returning data.

The API contract must explicitly reject direct Synapse access. Gateway bearer credentials are short-lived and audience-bound; they are not Synapse tokens. The gateway maps each credential to one encrypted upstream Matrix access token and never accepts a Synapse token from the browser. Gateway access decisions use app user ID, browser device ID, group ID, the mapped Matrix user/device identity, room ID, daily device-group grant, membership, and history ACL. A Matrix user identity cannot be reused across groups; each browser device has its own Matrix device ID and gateway credential. Do not rely solely on UI routes.

## Request examples

### Validate daily code

`POST /api/v1/groups/{groupId}/daily-access/validate`

```json
{ "code": "ABCD-EFGH-JKLM-NPQR" }
```

The server binds the request to the browser device cookie; a caller cannot select another device ID in the body.

Success response:

```json
{ "status": "valid", "validUntil": "2026-12-29T00:00:00+05:30", "deviceId": "app-device-id", "matrixIdentity": { "userId": "@pc_identity:example.org", "deviceId": "PC_DEVICE1" }, "gatewayCredential": "short-lived-group-scoped-jwt" }
```

The response does not contain the code, verifier, upstream Matrix access token, or encryption key. The gateway credential is scoped to this user's browser device, group, Matrix identity, and current daily grant, and expires at the group's local midnight. Invalid attempts return the same generic error regardless of whether code, membership, or group state failed, subject to usability and abuse review.

### Create invitation

`POST /api/v1/groups/{groupId}/members/invitations`

```json
{ "email": "member@example.com", "historyAccess": "from_join" }
```

`historyAccess` is an explicit required choice: `from_join` or `all_history`. Invite expires after 24 hours. Matching verified Google email is required.

## Error model

`400 INVALID_INPUT`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT`, `410 EXPIRED`, `423 GROUP_UNAVAILABLE`, `429 RATE_LIMITED`, `503 DEPENDENCY_UNAVAILABLE`. Errors never include sensitive values or reveal whether a guessed code prefix is correct.

## Security controls

- Validate all IDs, emails, timezone identifiers, names, and enum values.
- Use transaction boundaries for owner/member changes, daily credential transitions, and deletion jobs.
- Enforce request origin/CSRF for cookie-authenticated writes, OAuth state/nonce, secure cookies, and content security policy.
- Step-up authentication for device removal, ownership changes, account deletion, and group deletion.
- Rate-limit group creation, invite sends, code attempts, login/callback failures, and gateway endpoints by user/device/IP/group.
- CORS allowlist is same-origin; no wildcard credentials.
