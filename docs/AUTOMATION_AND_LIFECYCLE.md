# Automation and lifecycle

## Daily password rotation

1. A durable job calculates each group's next local calendar date using its IANA timezone and stores UTC boundaries.
2. Generate the next CSPRNG code before the boundary; store Argon2id verifier and encrypted outbox payload for mail retry.
3. At exact `valid_from_utc`, the old device/group grant expires and the new credential becomes current.
4. Email owner and active admins. Delivery attempts are idempotent; retry with exponential backoff and bounded attempts. Alert service operator on exhaustion without including code.
5. Each device validates code; successful validation creates a device/group/date grant that expires at `valid_until_utc`.
6. Reconciliation job checks missed boundaries, duplicate credentials, timezone changes, and stale grants.

If the email is late, members cannot obtain the code through PrivateCircle; admins may still distribute it once received. The UI shows an email-delivery delay to owners/admins without exposing code. Exact behavior during provider outage is a beta limitation.

## Invitation lifecycle

- Owner creates high-entropy one-time token; DB stores hash only.
- Email contains group name, inviter, expiry and acceptance link; no conversation content.
- Recipient must authenticate with the exact verified Google email.
- Token expires at 24 hours; revoke/accept are atomic and idempotent.
- Owner explicitly records history choice at creation; acceptance cannot silently change it.

## Inactivity lifecycle

- Activity source is accepted user-generated text message event from the gateway. System events, typing, presence, receipts, and password email do not count.
- For a never-active group, reference is `created_at`; otherwise `last_message_at`.
- A periodic sweep and per-group durable job are both safe; event transaction updates `last_message_at`, clears `warning_sent_at` and deletion schedule, and cancels stale jobs.
- Day 30: send one warning to owner/admins; store delivery state.
- Day 45: transaction changes group to `deletion_pending`, disables gateway access and starts 14-day restore window. Send notice.
- Any accepted user message before day 45 resets lifecycle. After day 45 the group is locked, so no message can reset it; owner may restore during window, then messaging resumes.
- Day 59: if still pending, permanently remove room data, app rows, credential records, grants, and jobs. Enqueue tombstones for backups. Send deletion notice if delivery is possible.

## Manual deletion and restore

- Owner confirmation uses step-up auth and exact group name confirmation.
- Access is cut at deletion start. Group stays restorable for 14 days.
- Restore is owner-only unless emergency ownership transfer has completed. Restore reactivates group and room membership from approved state; it does not restore revoked member access or erase any local copies.
- Permanent deletion job is idempotent and handles partial Synapse/API failures by retrying each resource. Mark deletion complete only after each subsystem confirms or is reconciled.

## Email types

1. Daily group code: actual code only to owner/active admins; local date/timezone and expiry; no chat content.
2. Inactivity warning: 30-day inactivity and day-45 access/deletion timeline.
3. Invitation: group, inviter, 24-hour expiry.
4. Member removal: group and effective time; no message content.
5. Group deletion: pending/permanent state and restore date.
6. Account/device security alert: event, time, recovery guidance; no secrets.

## Reliability rules

- Jobs use stable idempotency keys and transactional state transitions.
- Retry transient failures; dead-letter permanent failures; operator alert includes identifiers only.
- Use database time/UTC for comparisons and IANA timezone conversion for calendar boundaries.
- Scheduled job outages are reconciled at startup and periodically. A delayed job never extends yesterday's credential beyond the specified boundary.
- Test leap days, DST gaps/repeats, timezone changes, provider outage, worker restart, duplicate events, restore races, and backup restore.
