import { createHash, randomBytes } from "node:crypto";

export const INVITATION_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_EMAIL_ATTEMPTS = 5;

export function generateInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token.trim()).digest("hex");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function canManageMembers(role: string): boolean {
  return role === "owner";
}

export function canRemoveMember(input: {
  actorRole: string;
  actorUserId: string;
  targetRole: string;
  targetUserId: string;
}): { allowed: true } | { allowed: false; reason: "not_owner" | "cannot_remove_owner" | "cannot_remove_self" } {
  if (input.actorRole !== "owner") return { allowed: false, reason: "not_owner" };
  if (input.actorUserId === input.targetUserId) return { allowed: false, reason: "cannot_remove_self" };
  if (input.targetRole === "owner") return { allowed: false, reason: "cannot_remove_owner" };
  return { allowed: true };
}

export type InvitationRecord = {
  emailNormalized: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
};

export function canAcceptInvitation(input: {
  invitation: InvitationRecord | null;
  userEmailNormalized: string;
  emailVerified: boolean;
  now: Date;
}): { allowed: true } | { allowed: false; reason: "not_found" | "revoked" | "already_accepted" | "expired" | "email_unverified" | "email_mismatch" } {
  if (!input.invitation) return { allowed: false, reason: "not_found" };
  if (input.invitation.revokedAt) return { allowed: false, reason: "revoked" };
  if (input.invitation.acceptedAt) return { allowed: false, reason: "already_accepted" };
  if (input.invitation.expiresAt.getTime() <= input.now.getTime()) return { allowed: false, reason: "expired" };
  if (!input.emailVerified) return { allowed: false, reason: "email_unverified" };
  if (normalizeEmail(input.userEmailNormalized) !== normalizeEmail(input.invitation.emailNormalized)) {
    return { allowed: false, reason: "email_mismatch" };
  }
  return { allowed: true };
}

/** Exponential retry backoff for failed email deliveries, capped at 1 hour. */
export function computeEmailBackoffMs(attemptCount: number): number {
  const safeAttempt = Math.max(1, Math.min(attemptCount, MAX_EMAIL_ATTEMPTS));
  const baseMs = 60_000;
  return Math.min(baseMs * 2 ** (safeAttempt - 1), 60 * 60 * 1000);
}
