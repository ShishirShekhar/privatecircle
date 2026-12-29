# Contributing to PrivateCircle

Thank you for helping improve PrivateCircle! Every contribution should preserve the project's end-to-end encryption, gateway authorization, and privacy guarantees.

## Getting started

### Prerequisites

- Node.js **22+**
- Docker & Docker Compose (for local PostgreSQL, Synapse, and live integration tests)
- A Google OAuth web client ID/secret (only needed to test sign-in locally)

### Local setup

1. Fork and clone the repository, then install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in local values. **Never commit `.env.local` or `.local/`.**
3. Set up local Synapse and start containers:
   ```bash
   npm run matrix:setup
   docker compose up -d app-db synapse-db synapse
   npm run matrix:bootstrap-admin
   ```
4. Apply database migrations:
   ```bash
   node --env-file=.env.local ./node_modules/drizzle-kit/bin.cjs migrate
   ```
5. Run the gateway and web app in separate terminals:
   ```bash
   npm run gateway:dev
   npm run dev
   ```

See [README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full architecture.

## Security & architecture rules

Before changing code, keep these non-negotiable invariants in mind:

- **Never expose plaintext messages, encryption keys, or daily codes** to backend application tables, server logs, email content (except daily code delivery to owner/admins), or browser APIs.
- **Never bypass the Matrix authorization gateway** (`services/gateway/`) or expose Synapse administrative credentials to the browser.
- **Never weaken daily group-password enforcement**, server-side authorization checks, CSRF same-origin validation, or per-`(group, device)` crypto isolation.
- **Never commit secrets, `.env.local`, or `.local/synapse/`.**
- **Vertical slices:** User-facing changes should include backend logic, UI states (loading, empty, error, unauthorized), tests, and relevant doc updates together.

## Making changes

1. Create a focused branch from `main` (e.g., `feat/short-name`, `fix/short-name`, `docs/short-name`).
2. Add or update automated tests covering expected behavior, invalid inputs, authorization boundaries, and failure cases.
3. Run the verification suite locally before opening a pull request:
   ```bash
   npm run lint
   npm run typecheck
   npm run gateway:typecheck
   npx vitest run --maxWorkers=4
   npm run build
   npm audit --audit-level=high
   ```
4. If you touch the Matrix gateway, Synapse provisioning, or encryption logic, also run the live integration suite with Docker running:
   ```bash
   npm run test:integration
   ```
5. Open a pull request against `main` using the PR template. Wait for CI and security checks to pass.

## Reporting bugs or proposing features

- Use the GitHub issue templates for bugs and feature requests.
- For **security vulnerabilities**, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Code of conduct

Please follow our [Code of Conduct](CODE_OF_CONDUCT.md) in all project interactions.

## License

By contributing, you agree that your contributions will be licensed under the [Apache License 2.0](LICENSE).
