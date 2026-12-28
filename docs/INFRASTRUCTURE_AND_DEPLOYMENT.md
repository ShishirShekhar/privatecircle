# Infrastructure and deployment

## Target

India-based free-tier beta for approximately 100 total users. User requires strict $0/month including hosting, backups, domain, and email. This is not a production availability commitment. No deployment or paid resource is authorized by this document.

## Components

- Next.js web app and application API.
- Custom authorization gateway (blocking design gate).
- Synapse homeserver with federation disabled and private admin API.
- Application PostgreSQL database.
- Separate Synapse PostgreSQL database.
- Durable worker/scheduler and email outbox.
- Transactional email provider (Resend proposed).
- Encrypted offsite backup storage and monitoring, if a no-cost provider is selected.

## Docker model

- Local review/development uses `compose.yaml` (loopback-only `127.0.0.1` bindings for `app-db` and `synapse`, zero host ports for `synapse-db`, dedicated `internal: true` networks `app_internal` and `matrix_internal`).
- Isolated deployment uses `compose.yaml` overlaid with `compose.isolated.yaml`:
  - `app-db`, `synapse-db`, and `synapse` publish **zero** host ports (`ports: !reset []`).
  - `synapse` and `synapse-db` attach **only** to `matrix_internal` (`internal: true`); `app-db` attaches **only** to `app_internal` (`internal: true`).
  - Only `gateway` bridges `edge` → `app_internal` / `matrix_internal`, reaching Synapse via `http://synapse:8008`.
  - Validate the merged topology with `docker compose -f compose.yaml -f compose.isolated.yaml config`.
- Production-like beta requires persistent volumes or managed durable data services. Secrets are injected from environment/secret store; no hardcoded credentials. Synapse admin listener is not public.

## Free-tier feasibility

Free-tier product limits change. Current official pages checked during discovery show:

- Render says free web services have no persistent disk and their filesystem changes are lost on restart/redeploy; its free Postgres databases expire 30 days after creation ([Render free deployment docs](https://render.com/docs/free)). This is not suitable for durable Synapse/app state without another provider.
- Neon free plan lists 1 GB Postgres per project and compute suspension at quota; it describes free as appropriate for prototypes/small teams and has no uptime SLA ([Neon plans](https://neon.com/docs/introduction/plans)).
- Resend free plan currently lists 3,000 emails/month and 100/day ([Resend pricing](https://resend.com/pricing)). A 100-user product may fit ordinary daily-code volume but invite/security/deletion mail bursts and sender-domain setup must be considered.

These are examples, not a selected stack. A $0 beta might combine free providers, but could face sleeping services, quotas, limited backups, no SLA, data residency/terms constraints, and account suspension. Free-tier availability is not equivalent to a reliable production deployment. A locally owned always-on host would still require hardware, network, power, domain/TLS, and backups and is not assumed.

## Environment configuration

Keep `.env.example` current for public site URL, Google OIDC client ID/secret, app DB URL, private Synapse URL/admin token, gateway signing secret, Matrix-token encryption key and key ID, email API key/from address, job encryption key, backup credentials, and rate-limit settings. Use separate credentials per environment and a secrets manager or protected platform settings. The Matrix-token encryption key must be available only to the app backend and gateway, never the browser.

## Network and hardening

- Public: HTTPS web/API and gateway only.
- Private: Synapse admin API, internal worker, DB ports, metrics.
- Federation disabled; block federation endpoints at configuration and firewall/proxy layers.
- TLS everywhere; secure headers, CSP, HSTS, request size limits, timeouts, no public DB access.
- Database users have least privilege. App DB and Synapse DB have independent credentials and backups.
- Never put Synapse admin token in browser bundle, client env, logs, or public variable.

## Monitoring and logs

- Health checks, job lag, queue depth, email failures, DB capacity, gateway denials, auth anomalies, backup age, deletion backlog, and provider quota.
- Structured logs with IDs and result codes only. No codes, Matrix access tokens, OAuth tokens, message contents, encryption keys, or full user event payloads.
- Free monitoring may have retention/alert limitations; confirm before beta.

## Backup and disaster recovery

- Encrypt backups at rest with keys not stored in same backup location.
- Include app DB, Synapse DB, Synapse media/state, and required configuration, but never client private encryption keys.
- Define RPO/RTO only after provider selection; no guarantee on free tier.
- Restore into isolated environment, replay deletion tombstones, rotate compromised credentials, then expose service.
- Restore test at least quarterly during beta and before major upgrades.
- Deleted records must expire from backup within 30 days after deletion starts. Provider lifecycle controls must prove expiry.

## CI/CD and cost controls

- CI runs type/lint/tests/security checks; no deployment on unreviewed changes.
- Manual approval required for deployment; no public deployment until user separately authorizes.
- Disable paid overages/autospend where possible; monitor free quotas; never attach a payment method without explicit authorization.
- Document a stop-service/export path if provider changes free-tier terms.

## External dependencies

Google OIDC, Synapse/MCP ecosystem, chosen PostgreSQL providers, email provider, domain/TLS, free-tier hosting, optional backup/monitoring. Select only after checking current official terms, India region availability, privacy terms, data retention, and zero-cost behavior.
