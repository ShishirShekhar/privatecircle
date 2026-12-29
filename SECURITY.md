# Security Policy

## Security status notice

PrivateCircle is an open-source, end-to-end encrypted group messaging application currently in beta development. Its custom Matrix authorization gateway and selective history controls have automated tests and live local integration checks, **but have not yet undergone an independent third-party security audit**. Do not rely on it for life-safety or high-risk operational secrecy until an external audit is completed.

## Supported versions

| Version / Branch | Supported |
| --- | --- |
| `main` (latest commit) | Yes |
| Older commits / forks | No |

## Reporting a vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Instead, report suspected vulnerabilities privately using **GitHub Private Vulnerability Reporting**:

1. Open the repository's **Security** tab on GitHub.
2. Click **Report a vulnerability**.
3. Include a clear description, affected file paths or routes, reproduction steps, and potential impact.

If you cannot access Private Vulnerability Reporting, please contact the maintainer privately via the repository owner's GitHub profile before disclosing details publicly.

### What to expect

- Initial acknowledgement target: **within 72 hours**.
- Triage and severity assessment target: **within 7 days**.
- We will coordinate a fix and public disclosure timeline with you once the issue is verified.

## In-scope areas

- Matrix authorization gateway (`services/gateway/`) — route allowlisting, path traversal/encoding defenses, JWT scope verification, `/sync` and `/messages` timestamp filtering, direct-to-Synapse bypass resistance.
- End-to-end encryption client (`src/lib/matrix-browser-client.ts`, `src/lib/matrix-browser-utils.ts`) — Rust/WASM crypto initialization, IndexedDB isolation, room-scoped Megolm key export/import, recovery-key handling.
- Daily group-password enforcement — Argon2id verification, rate limiting, timezone expiry boundaries, encrypted email outbox.
- Authentication, sessions, CSRF, and authorization (`src/app/auth/`, `src/app/api/v1/`, `src/lib/session.ts`, `src/lib/http.ts`).
- Database migrations and token encryption at rest (`src/lib/matrix-token-crypto.ts`, `drizzle/`).

## Out-of-scope / known limitations

- Previously decrypted/copied messages on authorized member devices cannot be remotely erased.
- Server-visible operational metadata (account/device IDs, group membership, sender IDs, timestamps, IPs, read receipts, presence).
- Denial-of-service reports against third-party free-tier infrastructure.
- Vulnerabilities requiring physical access to an already unlocked, trusted user device.
- Findings in upstream dependencies without a demonstrated impact on PrivateCircle (please report upstream and open a tracking note if PrivateCircle needs an upgrade).
