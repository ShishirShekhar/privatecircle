# PrivateCircle

PrivateCircle is a Google-authenticated group chat for private, end-to-end encrypted conversations. Each group has one continuing conversation room and a separate daily access password. A member must validate the current password on each device before that device can access that group. Owners control membership and decide whether each newly added member receives prior history.

## Run locally

1. Install packages with `npm install`.
2. Copy `.env.example` to `.env.local`. Replace the app/session and encryption placeholders with unique random values, then enter your Google OAuth web client ID and secret.
3. In Google Cloud, authorize `http://localhost:3000/auth/google/callback` as a redirect URI.
4. Start the local app database with `docker compose --env-file .env.local up -d app-db`. The example `DATABASE_URL` matches the Compose service's local-only password.
5. Apply the app schema with `npm run db:migrate`.
6. Generate the local Synapse config and secrets with `npm run matrix:setup`.
7. Start Synapse and its separate database with `docker compose --env-file .env.local up -d synapse-db synapse`. The homeserver config under `.local/synapse` is local-only and ignored by Git. Federation and public registration are disabled.
8. Start PrivateCircle with `npm run dev` and open `http://localhost:3000`.

If `.env.local` changes while the server is running, restart `npm run dev` so Next.js reloads the environment. The email provider is optional for local sign-in and group creation; Synapse is needed for chat integration.

## Current product decisions

- Responsive web app only; Google sign-in; any Google account may register and create groups.
- Groups have at most 100 members. Planning target is about 100 total users in year one.
- Each group keeps one Matrix room. The password rotates at midnight in the group's IANA timezone (Asia/Kolkata by default).
- Owners and active admins receive the daily code by email and manually share it with members through another channel. Their inboxes are trusted for code delivery.
- Strict per-device, per-group access is required. Standard Matrix room membership is account-level, so an authorization gateway or another custom design must be validated before implementation.
- E2EE is mandatory. No server-side plaintext indexing. No message attachments in the first release. Google profile photos and built-in group avatars are allowed.
- Inactivity warning at day 30; deletion starts at day 45; restore is available for 14 days; backups expire within 30 days after deletion starts.
- Target is a $0/month free-tier beta. Availability, persistence, email quotas, backup, and recovery limitations must be disclosed.

## Documentation

See [DOCUMENTATION_INDEX.md](docs/DOCUMENTATION_INDEX.md) for the complete product and technical specification. The initial proposal is not an implementation approval. Development must wait for the exact user instruction `APPROVE IMPLEMENTATION` after documentation review and revision.

For the current phase, completed items, blockers, and next steps, see [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md). Update that ledger at every milestone; consult code and tests when verifying actual behavior.

## Critical architecture gate

The product requires selective history access and per-device/per-group daily enforcement while retaining one long-lived encrypted room. Those requirements are not provided by stock Matrix room membership and history settings. The architecture documents define a custom gateway and client-side key release as a candidate only. A security-reviewed feasibility spike must prove that no direct Matrix API or device path bypasses the controls and that message bodies remain E2EE. If that cannot be proven, implementation stops and the owner decides whether to change a requirement.
