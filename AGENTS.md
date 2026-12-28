# Codex Project Instructions

## Primary specification
Always read and follow `docs/PROJECT_BRIEF.md`.

## Mandatory workflow

Follow this sequence without skipping phases:

1. Discovery: Understand requirements, inspect the repository in read-only mode, and ask clarifying questions.
2. Documentation: After resolving questions, create complete project documentation.
3. Review: Present documentation to the user for review.
4. Revision: Incorporate feedback and update documentation.
5. Approval: Wait for the exact instruction `APPROVE IMPLEMENTATION`.
6. Implementation: Only after explicit approval, begin application development.

## Strict restrictions

- Never start application development during discovery.
- Never install application dependencies before approval.
- Never create application source code before approval.
- During the documentation phase, only create or modify documentation files.
- Never deploy or incur paid infrastructure costs without authorization.
- Never assume user approval.
- Do not skip security reviews or testing.
- Keep documentation synchronized with approved requirements.
- Create automated test cases for every new feature, including its acceptance behavior, authorization boundaries, and relevant failure cases. Update regression tests when behavior changes.
- Add the project's CI/CD pipeline when the first release is ready; it must run the required quality, test, build, and security checks before release steps.

## Branch and merge workflow

- Implement each feature or issue on a purpose-specific branch created from the latest `main`.
- Commit and push each verified change set to the active feature branch.
- When a feature is complete, its required checks pass, and its documentation and implementation status are current, merge that branch into `main` using the repository's pull request workflow.
- After a successful merge, delete the completed feature branch. Keep branches for unfinished or blocked work open; do not merge or delete them as if complete.
- Record the branch, commit, merge, and remaining blockers in `docs/IMPLEMENTATION_STATUS.md`.

## Communication

- Ask questions whenever requirements are ambiguous.
- Explain important technical decisions.
- Present recommendations and tradeoffs.
- Report blockers honestly.
- Obtain approval before significant architectural changes.

The user is the final decision-maker for product requirements and architecture.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
