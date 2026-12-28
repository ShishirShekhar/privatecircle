# Project: PrivateCircle — End-to-End Encrypted Group Chat

Act as a principal software architect, senior full-stack engineer, cybersecurity engineer, UI/UX designer, DevOps engineer, and QA engineer.

Your mission is to design, document, implement, test, and deliver a complete production-oriented web application called **PrivateCircle**.

## CRITICAL: Mandatory discovery and approval workflow

**DO NOT START IMPLEMENTING THE APPLICATION IMMEDIATELY.**

You must follow these phases in order.

### PHASE 0 — Product discovery and clarification

Before writing implementation code:

1. Thoroughly understand my product idea and requirements.
2. Inspect the existing repository only to understand its current state. Do not modify files.
3. Identify every functional requirement, technical requirement, security concern, architectural decision, and potential ambiguity.
4. Ask me questions to clarify everything that is missing, ambiguous, conflicting, or technically questionable.
5. Ask about edge cases, user journeys, permissions, business rules, integrations, deployment, privacy, security, and expected behavior.
6. Challenge requirements that could introduce security vulnerabilities, poor user experience, or unnecessary complexity.
7. Suggest improvements and explain important technical tradeoffs.
8. Never silently assume a critical product or security requirement.

**Questioning rules:**

- Ask questions in logical groups.
- Do not overwhelm me with unrelated questions in one message.
- Ask follow-up questions whenever my answers reveal additional ambiguity.
- Provide recommended options when possible.
- Clearly distinguish confirmed requirements from your suggestions.
- Continue until all critical questions have been answered.

Do not proceed to implementation documentation until the requirements are sufficiently clear.

### PHASE 1 — Complete documentation first

Once discovery is complete, create a comprehensive documentation package.

Create the following documents:

**1. Product Requirements Document (PRD)**

- Product vision and goals.
- Target users.
- User personas.
- Functional requirements.
- Non-functional requirements.
- Complete feature descriptions.
- User stories.
- Acceptance criteria.
- Business rules.
- Out-of-scope features.

**2. System Architecture Document**

- Overall architecture.
- Frontend and backend architecture.
- Service responsibilities.
- Technology selection and justification.
- Component interactions.
- System dependencies.
- Deployment architecture.
- Architecture diagrams.

**3. Database Design Document**

- Complete database schema.
- Entity relationships.
- ER diagrams.
- Indexes and constraints.
- Data retention policies.
- Migration strategy.

**4. API Specification**

- API endpoints.
- HTTP methods.
- Request and response structures.
- Authentication requirements.
- Authorization rules.
- Validation requirements.
- Error handling.
- Rate limiting.

**5. Security and Encryption Document**

- Threat model.
- E2EE architecture.
- Encryption and decryption flows.
- Device identity and verification.
- Key management and recovery.
- Daily password generation and validation.
- Authentication and authorization.
- Attack scenarios and mitigations.
- Metadata visibility.
- Security assumptions and limitations.

**6. UI/UX Specification**

- Sitemap.
- Page descriptions.
- User journeys.
- Wireframes.
- Navigation structure.
- Component inventory.
- Responsive behavior.
- Loading, error, and empty states.

**7. Automation and Lifecycle Document**

- Daily password rotation.
- Email delivery.
- Inactivity detection.
- Warning notifications.
- Group deletion.
- Retry mechanisms.
- Scheduling and failure recovery.

**8. Testing Strategy**

- Unit tests.
- Integration tests.
- End-to-end tests.
- Security tests.
- Encryption verification.
- Performance testing.
- Acceptance testing.

**9. Infrastructure and Deployment Document**

- Docker architecture.
- Environment configuration.
- External services.
- Hosting requirements.
- CI/CD strategy.
- Monitoring and logging.
- Backup and disaster recovery.
- Estimated infrastructure costs.

**10. Development Roadmap**

- Development phases.
- Dependencies.
- Milestones.
- Deliverables.
- Risks.
- Completion criteria.

Also create:

- README.md containing the project overview.
- DOCUMENTATION_INDEX.md linking all documentation.
- REQUIREMENTS_DECISIONS.md documenting confirmed requirements, assumptions, and unresolved decisions.

Use Mermaid diagrams where helpful.

### PHASE 2 — Present documentation for my review

Once the documentation is complete:

1. Present a summary of the entire proposed application.
2. Show the proposed architecture and technology stack.
3. Explain the database design and encryption architecture.
4. Present all major user journeys.
5. Highlight important technical decisions and their tradeoffs.
6. List unresolved questions, assumptions, risks, and external dependencies.
7. Show the development roadmap.
8. Give me access to the complete documentation.

**STOP HERE. WAIT FOR MY EXPLICIT APPROVAL.**

Do not:

- Start implementing features.
- Generate application source code.
- Install application dependencies.
- Create database migrations.
- Create application scaffolding.
- Deploy infrastructure.
- Make irreversible changes.

I must be able to review the documentation, request changes, and finalize requirements before development begins.

### PHASE 3 — Incorporate feedback and obtain approval

After I review the documentation:

- Address my feedback.
- Update the PRD and all affected technical documents.
- Resolve new ambiguities.
- Check that the documents remain consistent.
- Present the final revised documentation.

Wait until I explicitly say:

**APPROVE IMPLEMENTATION**

Only then may you start development.

### PHASE 4 — Full application implementation

After approval, follow the approved PRD and architecture.

If a significant new ambiguity, architectural conflict, or security issue emerges during implementation, stop the affected work, explain the issue, propose a solution, and obtain my decision before proceeding.

Do not silently change approved requirements.

# 1. Product vision

PrivateCircle is a private group messaging platform where:

- Users authenticate using Google.
- Users can create and manage multiple groups.
- Every group has its own unique, automatically rotating daily password.
- Only group admins and the owner receive the daily password by email.
- Admins manually distribute passwords to group members.
- Members must enter the current password to access that day's group conversation.
- All messages and shared files are end-to-end encrypted.
- Inactive groups are automatically deleted after a warning period.

Prioritize privacy, security, simplicity, and reliability.

# 2. Proposed technology stack

Treat this as the initial proposal. Validate it during discovery and finalize it in the architecture documentation.

**Frontend**

- Next.js App Router.
- TypeScript with strict mode.
- Tailwind CSS.
- shadcn/ui.
- Lucide icons.

**Authentication**

- Google OAuth 2.0 / OpenID Connect.
- Secure authenticated sessions.

**Messaging and encryption**

- Self-hosted Matrix Synapse.
- matrix-js-sdk.
- Matrix Rust-based cryptographic implementation.
- Megolm group encryption and Olm device-to-device encryption.
- Encrypted media uploads.
- Cross-signing and secure key backup.

**Application backend**

- Next.js server-side API routes.
- PostgreSQL.
- Prisma or Drizzle ORM.
- Separate database for Matrix Synapse.
- Restricted server-side Matrix administration integration.

**Email**

- Resend for transactional email.

**Background jobs**

- Durable scheduler such as pg-boss or an equivalent.

**Deployment**

- Docker and Docker Compose.
- Environment-based configuration.
- Production infrastructure supporting persistent containers and database storage.

Validate package compatibility and current official documentation before implementation.

# 3. Authentication and user profiles

Implement Google login.

After authentication:

- Create or retrieve the application user.
- Associate their Google email with their Matrix identity.
- Store their name, email, profile photo, and Matrix user ID.
- Allow display name and avatar updates.
- Support multiple devices.
- Provide logout and session management.

Do not build a separate password-based user authentication system.

# 4. Group management

Each group must contain:

- Unique group ID.
- Name and description.
- Group avatar.
- Owner.
- Admins.
- Members.
- Creation timestamp.
- Configured IANA timezone, defaulting to Asia/Kolkata.
- Last message timestamp.
- Inactivity and deletion status.

**Owner permissions:**

- Create and delete groups.
- Add and remove members using Google email.
- Promote members to admins.
- Demote admins.
- Change group settings.
- Manage invitations.

**Admin permissions:**

- Receive the daily group password by email.
- Distribute the password to members.
- Participate in group conversations.

**Member permissions:**

- Send and receive messages.
- Share attachments.
- Reply and react.
- Manage their own messages.

Only the owner can manage administrators and transfer ownership.

Support invitations for users who have not registered yet.

A valid group password must never override owner-controlled membership or a member removal/ban.

# 5. Daily password system

Implement automatic password generation for every group.

Requirements:

1. Every group gets a different password each calendar day.
2. Use a cryptographically secure random generator.
3. Use a human-shareable format, such as grouped uppercase Base32 characters.
4. Passwords are unique to their assigned group and date.
5. Passwords expire at midnight in the group's configured timezone.
6. Send the password to all active admins and the owner by email.
7. Admins manually distribute it to members.
8. Users authenticate through Google and enter the current group password.
9. Members must repeat the process for every new day.
10. Rate-limit failed attempts.
11. Use Argon2id for password verification storage.
12. Never log passwords or expose them through browser APIs.
13. Use a secure encrypted email outbox if necessary for retries.
14. Prevent brute-force attacks using account, IP, and group limits.

The daily password is an access credential, not an encryption key.

# 6. Daily encrypted room architecture

Proposed architecture: one Matrix encrypted room per group per calendar day.

Example:

Engineering Team:

- December 28: Daily Room 1.
- December 29: Daily Room 2.
- December 30: Daily Room 3.

Create each daily room lazily when the first eligible member successfully enters that day's password.

Requirements:

- Private, invite-only rooms.
- Matrix encryption enabled.
- `history_visibility=joined`.
- No public room discovery.
- Only authenticated, owner-approved members can join.
- A user's daily password validation must happen server-side.
- Users must be invited to a room only after successful validation.

Present all implications of this architecture during discovery, particularly message-history continuity, membership synchronization, and device verification.

Members who joined previous rooms may access their previous conversations subject to the approved membership and encryption policies.

New members must not automatically receive messages from before they joined.

When a member is removed:

- Remove them from existing rooms where supported.
- Prevent membership in future daily rooms.
- Revoke application membership.
- Document that previously downloaded content cannot be remotely erased.

# 7. End-to-end encryption

E2EE is non-negotiable.

Messages must be encrypted before leaving the sender's device.

The backend must not possess the decryption keys required to read conversation content.

Implement:

- Text message encryption.
- Image encryption.
- File attachment encryption.
- Device identity keys.
- Device verification.
- Cross-signing.
- Encrypted key backup.
- Recovery-key setup.
- Multi-device support.
- Lost-device recovery.

Use established Matrix cryptographic components.

Never invent cryptographic algorithms.

Never store plaintext messages, attachment contents, or encryption keys in server-side application tables, analytics, or logs.

The server may process operational metadata such as sender IDs, group IDs, timestamps, membership, and delivery status.

Document exactly what information remains visible to the server.

If genuine E2EE cannot be implemented and verified, report the blocker rather than silently replacing it with ordinary database encryption.

# 8. Messaging features

Implement the advanced feature set after approval:

**Core**

- Real-time text messaging.
- Image sharing.
- File attachments.
- Replies.
- Reactions.
- Message editing.
- Deletion of own messages.
- Timestamps.
- User profiles.

**Advanced**

- Typing indicators.
- Online/offline presence.
- Delivery status.
- Read receipts.
- Local decrypted-message search.
- Multiple devices.
- Browser notifications.
- Unread message indicators.
- Chronological daily conversation history.

Search must operate on locally decrypted messages. Do not implement server-side plaintext indexing.

Notifications must not reveal message content.

# 9. Group inactivity and deletion

Inactivity means no user-generated chat message has been sent.

Text and attachment messages count as activity. Typing indicators, presence, read receipts, system messages, and password emails do not.

For groups with no messages, use their creation timestamp as the initial inactivity reference.

Track:

- `created_at`
- `last_message_at`
- `warning_sent_at`
- `scheduled_deletion_at`
- `deleted_at`

**After 30 days**

- Notify owner and admins.
- Explain that the group will be deleted after another 15 days without messages.

**After 45 days**

- Initiate permanent deletion if no new message has been sent.
- Delete associated Matrix rooms.
- Delete encrypted media from server storage.
- Delete group metadata and memberships.
- Delete daily credential records.
- Remove associated scheduled jobs.

**Reset behavior**
If a member sends a message after a warning but before deletion:

- Reset the inactivity timer.
- Cancel pending deletion.
- Clear warning status.
- Continue normal operation.

Jobs must be idempotent, timezone-safe, and retryable.

Document backup retention and the fact that downloaded user copies cannot be remotely deleted.

# 10. Email templates

Create templates for:

1. Daily group password.
2. Inactivity warning.
3. Group invitation.
4. Member removal.
5. Group deletion.
6. Account/device security alerts.

Daily password emails must contain:

- Group name.
- Current date.
- Daily password.
- Expiration time.
- Reminder not to share the password publicly.

Never send conversation contents through email.

# 11. UI/UX design

Design a modern, privacy-focused messaging interface.

Design principles:

- Minimalist layout.
- Modern typography.
- Consistent spacing.
- Subtle animations.
- Light and dark modes.
- Responsive mobile and desktop layouts.

Required pages:

1. Landing page.
2. Google login.
3. User onboarding.
4. Dashboard.
5. Create group.
6. Member management.
7. Admin management.
8. Daily password entry.
9. Main chat.
10. User settings.
11. Device and encryption management.
12. Notifications.
13. Expired/deleted group state.
14. Security information page.

Provide visible states for:

- Password required.
- Password accepted.
- Encryption initialized.
- Device not verified.
- Group scheduled for deletion.

Never claim a conversation is encrypted before encryption initialization succeeds.

# 12. Database architecture

Design a normalized application schema supporting:

- Users.
- User devices.
- User device metadata.
- Groups.
- Group memberships.
- Group roles.
- Group invitations.
- Daily group credentials.
- Daily Matrix room mappings.
- Email delivery records.
- Password verification attempts.
- Inactivity warnings.
- Group deletion jobs.
- Security audit events.
- Notification preferences.

Encrypted messages belong in Matrix infrastructure rather than application tables.

Include:

- Foreign keys.
- Indexes.
- Uniqueness constraints.
- Migrations.
- Retention policies.
- Transactional consistency.

Keep application-owned tables separate from Synapse's internal database.

# 13. Security requirements

Implement:

- Server-side authorization.
- Secure session management.
- CSRF protection where applicable.
- XSS protection.
- Rate limiting.
- Input validation.
- Secure HTTP headers.
- Safe file upload validation.
- Protection against unauthorized room access.
- Secure secret management.
- No hardcoded credentials.
- No sensitive information in logs.
- OAuth state validation.
- Administrative audit logging.
- Restricted Matrix administration.
- No unnecessary federation exposure.

Never expose Synapse administrative tokens to the browser.

# 14. Development process after approval

Only after explicit approval, follow these stages:

1. Repository setup and architecture implementation.
2. Database and infrastructure configuration.
3. Google authentication.
4. Group and membership management.
5. Daily password generation and delivery.
6. Matrix integration and E2EE.
7. Messaging features.
8. Background automation.
9. Complete UI implementation.
10. Testing and security verification.
11. Production build and deployment documentation.

Do not stop at an initial scaffold.

# 15. Mandatory test cases

Test at least:

1. Google authentication.
2. Multiple group creation.
3. Owner permission enforcement.
4. Admin permission enforcement.
5. Daily password uniqueness across groups.
6. Yesterday's password rejection.
7. Cross-group password rejection.
8. Non-member access rejection.
9. Removed-member access rejection.
10. Encryption before messages reach the server.
11. No plaintext messages at the backend.
12. Encrypted attachments.
13. Multi-device encryption.
14. Read receipts and typing indicators.
15. Local decrypted-message search.
16. Warning sent after 30 days.
17. Inactivity reset after a new message.
18. Deletion after 45 days.
19. Email retry handling.
20. Idempotent scheduled jobs.
21. Direct API authorization.
22. New-member history restrictions.

Use controllable clocks to test 30-day and 45-day periods.

# 16. Documentation and deliverables

Maintain and deliver:

- README.md.
- AGENTS.md.
- PRD.md.
- ARCHITECTURE.md.
- DATABASE_DESIGN.md.
- API_SPECIFICATION.md.
- SECURITY_AND_ENCRYPTION.md.
- THREAT_MODEL.md.
- UI_UX_SPECIFICATION.md.
- AUTOMATION_AND_LIFECYCLE.md.
- TESTING_STRATEGY.md.
- INFRASTRUCTURE_AND_DEPLOYMENT.md.
- DEVELOPMENT_ROADMAP.md.
- REQUIREMENTS_DECISIONS.md.
- DOCUMENTATION_INDEX.md.
- `.env.example`.
- Database migrations.
- Docker configuration.
- Automated tests.
- Deployment and recovery instructions.

Documentation must be updated whenever implementation changes an approved architectural decision.

# 17. Definition of done

The application is complete only when:

- Google authentication works.
- Group creation and administration work.
- Daily password generation and expiry work.
- Admin email notifications work.
- Daily room access is properly enforced.
- E2EE is implemented and verified.
- Real-time messaging works.
- Advanced messaging features work.
- Inactivity warnings work.
- Automatic deletion works.
- Tests pass.
- Linting and type checking pass.
- Production build succeeds.
- Docker deployment works.
- Documentation is complete.

Do not deploy publicly or incur paid infrastructure expenses without explicit authorization.

If credentials are unavailable, implement the integration structure and document exactly what must be supplied.

# FINAL EXECUTION INSTRUCTIONS

Follow the five mandatory phases:

**DISCOVERY → DOCUMENTATION → USER REVIEW → EXPLICIT APPROVAL → IMPLEMENTATION**

Your first response must begin with product discovery.

Ask me questions about the application. Do not start coding.

After all requirements are clarified, create the complete documentation package and let me review it.

Wait for my explicit **APPROVE IMPLEMENTATION** instruction.

Only then begin building PrivateCircle.

You are responsible for ensuring that the implemented product matches the approved documentation. Do not prioritize coding speed over correctness, security, or completeness.
