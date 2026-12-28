# Implementation status ledger

Last updated: 2026-12-28

## Purpose

This is the short, current checkpoint for PrivateCircle. Update it whenever a discovery decision, documentation revision, implementation milestone, test result, deployment action, or blocker changes. A future contributor or AI session should read this file and the linked relevant docs first to understand current progress without re-reading every source file.

This ledger is a navigation aid, not proof that code behaves as documented. Before changing or asserting implementation behavior, inspect the relevant code and tests. Keep this page concise; put detailed requirements, design, and test evidence in the linked documents.

## Current phase

**Phase 4 — Implementation (approved).** The user gave the exact instruction `APPROVE IMPLEMENTATION`. Work is on `codex/privatecircle-implementation`, pushed to the configured GitHub origin. Start with Matrix gateway/E2EE feasibility and the app foundation. Do not deploy or incur paid costs.

## Completed

- Read `AGENTS.md` and `docs/PROJECT_BRIEF.md` in full.
- Inspected the initial repository read-only. At that time it contained the two instruction/brief files; it was not a Git repository.
- Completed product discovery with the user; recorded product, security, lifecycle, scale, and cost decisions.
- Drafted `README.md` and the PRD, architecture, database, API, security/encryption, threat model, UI/UX, lifecycle, testing, infrastructure, roadmap, decisions, and documentation index.
- Identified strict per-device/per-group Matrix authorization and selective room history as blocking feasibility/security gates.
- Added the requested progress ledger.
- Created and pushed the initial documentation commit `c2352d3` to `codex/privatecircle-implementation`.
- Verified registry versions for Next.js 16.5.3, matrix-js-sdk 45.4.0, React 19.3.1, TypeScript 7.1.2, Drizzle ORM 0.45.4, openid-client 6.9.1, and Fastify 5.12.10. No dependencies have yet been installed.

## Remaining before implementation approval

1. Validate a per-device, per-group Matrix gateway on every required API path.
2. Validate selective history/key release and E2EE behavior.
3. Build the approved application and automation in roadmap order.
4. Run implementation and security tests; update docs and this ledger with evidence.
5. Do not deploy or spend money without separate authorization.

## Current work

- Registry compatibility checked; next create the web/gateway workspace and a narrowly scoped authorization proof.
- Google credentials and deployment provider credentials are not present; integration structure can be implemented, but live OAuth/provider verification will need supplied credentials.
- Exact free-tier provider remains unselected; no external resources created.

## Blocking risks and decisions

- The custom gateway/history design may not be feasible or safe enough. If it cannot be demonstrated and reviewed, stop and ask the user to change requirements; never silently weaken the daily gate or E2EE.
- Free-tier infrastructure has no production SLA and may suspend or expire data/services.
- Emergency owner-transfer review and timezone-change boundary behavior need final operational wording.

## Update format

At each milestone, update:

- **Done:** concrete deliverables, with links.
- **In progress:** current task and owner/next action.
- **Remaining:** next work items in dependency order.
- **Blocked:** decision or technical proof needed, and why.
- **Verification:** exact checks run and outcome; do not claim checks that were not run.
- **Last updated:** date.

Do not use “complete” without a link or evidence. Record deviations from approved docs and update those docs in the same milestone.
