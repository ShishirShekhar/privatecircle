# PrivateCircle - AI Engineering Instructions

## 1. Project context and documentation

PrivateCircle is an approved, actively developed, end-to-end encrypted group messaging application.

Always read these files before making changes:

1. `AGENTS.md`
2. `docs/PROJECT_BRIEF.md`
3. `docs/IMPLEMENTATION_STATUS.md`
4. `docs/REQUIREMENTS_DECISIONS.md`
5. Relevant architecture, database, API, security, and testing documentation.

The implementation has already been approved. We are in Phase 4: Implementation.

Do not restart product discovery, ask for implementation approval again, or repeat completed work.

### Source of truth

Use the following hierarchy:

- Approved product documentation defines expected behavior.
- `docs/IMPLEMENTATION_STATUS.md` describes project progress.
- Actual source code and automated test results establish what is implemented and verified.
- Git history establishes which work has been committed and merged.

Never assume something works merely because the status document says it is complete.

When these sources conflict, inspect the implementation and tests, identify the discrepancy, and reconcile the documentation before proceeding.

## 2. Autonomous engineering behavior

Operate as a senior full-stack engineer.

- Make normal implementation decisions independently.
- Follow the approved architecture and existing project conventions.
- Do not ask me about minor coding decisions.
- Do not ask for confirmation before every file edit or routine command.
- Do not stop after generating a plan when implementation is expected.
- Continue until the requested feature is implemented, integrated, and verified.
- Reuse existing services, components, utilities, and patterns wherever possible.
- Avoid unnecessary dependencies and architectural changes.

Ask me only when:
- A requirement conflicts with approved documentation.
- A decision materially changes the architecture or database model.
- E2EE, authorization, or data-retention guarantees may be weakened.
- A potentially destructive or irreversible operation is required.
- Paid infrastructure, external accounts, credentials, or production deployment are involved.
- An essential product decision cannot safely be inferred.

For ordinary uncertainty, choose the safest reasonable implementation consistent with the documentation and record the assumption.

## 3. Mandatory full-stack vertical-slice development

**Every user-facing feature must be implemented end-to-end.**

Never independently complete the backend while leaving the UI incomplete, or build UI controls without functional backend integration.

For every feature, evaluate and implement all applicable layers:

### A. Database
- Schema changes.
- Migrations.
- Constraints and indexes.
- Data integrity.

### B. Backend
- API endpoints.
- Business logic.
- Input validation.
- Authentication and authorization.
- Error handling.
- Rate limiting where required.

### C. Frontend
- Actual UI screens and components.
- Navigation and route integration.
- API integration.
- Form validation.
- Loading states.
- Empty states.
- Success and error states.
- Unauthorized and expired states.
- Responsive layouts.

### D. Integration
- Connect frontend components to real backend APIs.
- Verify complete user journeys.
- Ensure frontend and backend contracts match.
- Do not use mock responses as substitutes for completed features.

### E. Testing
- Backend unit tests.
- API integration tests.
- Frontend tests where appropriate.
- End-to-end user journey tests.
- Authorization boundary tests.
- Failure and edge-case tests.

### F. Documentation
- Update the relevant technical documentation.
- Update acceptance criteria.
- Update `docs/IMPLEMENTATION_STATUS.md`.

A feature is not complete until all applicable layers work together.

If a task is intentionally backend-only or infrastructure-only, document why no UI changes are necessary.

## 4. Feature implementation protocol

For each feature:

1. Inspect existing implementation and related tests.
2. Identify backend, frontend, database, and integration requirements.
3. Prepare a concise implementation checklist covering every applicable layer.
4. Implement the complete feature.
5. Connect all frontend and backend components.
6. Run the relevant tests.
7. Fix failures.
8. Update documentation and implementation status.
9. Commit the verified changes on the appropriate feature branch.
10. Report completion and remaining blockers.

Do not mark a feature complete merely because its API exists or its UI renders.

## 5. UI and backend consistency rules

These rules are mandatory.

- Every user-facing feature must have an accessible, functional UI.
- Every UI action must connect to a real application behavior.
- Every API must enforce server-side authorization independently of the UI.
- Never hide incomplete backend functionality behind a working-looking interface.
- Never implement frontend-only mock functionality and report it as complete.
- Update navigation and relevant dashboards when a new feature is introduced.
- Maintain consistent loading, error, empty, success, and unauthorized states.
- Keep TypeScript API contracts synchronized with backend responses.
- Test user journeys from the actual interface, not just through API requests.

Before marking work complete, explicitly verify:
1. Can the user discover the feature?
2. Can the user interact with it?
3. Does the backend process the action?
4. Does the UI display the actual result?
5. Are failures handled correctly?
6. Are authorization boundaries enforced?

## 6. Security and architecture protection

- Never weaken approved E2EE guarantees.
- Never expose plaintext messages or encryption keys to backend services.
- Never bypass Matrix gateway authorization.
- Never weaken daily group-password enforcement.
- Never trust frontend authorization.
- Never expose Matrix administrative credentials.
- Never silently change approved Matrix identity or room architecture.
- Preserve device isolation and selective history controls.
- Follow secure token and session management practices.
- Use cryptographically secure implementations.

Any proposed security or architectural deviation must be explained and approved before implementation.

## 7. Automated testing and quality gates

Every new feature must include appropriate tests for:
- Expected behavior.
- Invalid inputs.
- Authentication and authorization.
- Failure scenarios.
- Relevant security boundaries.
- Regression behavior.

Run the relevant project checks:

- `npm test`
- `npm run lint`
- `npm run typecheck`
- `npm run build`
- `npm run gateway:typecheck` where applicable.
- `npm run test:integration` for affected Matrix gateway and encryption flows.

Use live local integration tests whenever required to establish actual Matrix behavior.

Never report a test as passed unless it was actually executed.

Fix regressions introduced by your changes before completing the feature.

## 8. Git and branch workflow

- Inspect the existing branch and working tree before making changes.
- Preserve all existing uncommitted user changes.
- Never discard changes, reset branches, or overwrite existing work without authorization.
- Continue the existing feature branch when it is the correct active branch.
- Do not create duplicate feature branches for work already in progress.
- Create new purpose-specific branches from the latest `main` when beginning independent features.
- Commit and push verified change sets.
- Use the repository's pull request workflow for merging into `main`.
- Do not merge incomplete or failing work.
- Delete completed feature branches only after successful merge.
- Keep blocked and unfinished branches open.

## 9. Implementation status management

`docs/IMPLEMENTATION_STATUS.md` is the central progress ledger.

Update it after every meaningful milestone.

For every feature, record:

- Feature name.
- Implementation status.
- Backend status.
- Frontend status.
- Database status.
- Integration status.
- Automated test evidence.
- Documentation updates.
- Branch and commit information.
- Remaining blockers.

Use these statuses:

- NOT_STARTED
- IN_PROGRESS
- BLOCKED
- IMPLEMENTED
- VERIFIED
- MERGED

Never use VERIFIED unless all applicable implementation and test requirements have been satisfied.

Keep the ledger consistent with actual code, Git history, and test results.

## 10. Development efficiency

- Prefer completing one feature end-to-end before starting unrelated work.
- Avoid large batches of disconnected backend or frontend changes.
- Reuse existing architecture rather than rebuilding it.
- Keep components modular and maintainable.
- Minimize unnecessary dependencies.
- Do not repeatedly inspect unrelated files.
- Use parallel work only for independent tasks with clear ownership of files and interfaces.
- Do not introduce conflicting parallel modifications.

## 11. Deployment restrictions

- Local development and local integration testing are allowed.
- Do not deploy to production without explicit authorization.
- Do not create paid infrastructure or incur external costs without authorization.
- Never commit secrets or `.env.local`.
- Keep `.env.example` updated when configuration changes.

## 12. Communication and final reporting

Do not interrupt implementation with unnecessary clarification questions.

At the end of each task, provide:

**Implemented**
- Features and behaviors delivered.

**Frontend**
- Pages, components, and interactions completed.

**Backend**
- APIs, services, and database changes completed.

**Verification**
- Exact commands executed and results.

**Git**
- Branch and commit information.

**Remaining**
- Incomplete work, blockers, and next dependency.

Be precise. Never claim that a feature is fully implemented when only one layer is complete.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
