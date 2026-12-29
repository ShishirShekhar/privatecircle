"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type MemberItem = {
  userId: string;
  displayName: string;
  role: "owner" | "admin" | "member";
  historyAccess: "from_join" | "all_history" | null;
  joinedAt: string;
};

export type PendingInvitationItem = {
  id: string;
  email: string;
  historyAccess: "from_join" | "all_history";
  expiresAt: string;
};

export function GroupMembersPanel({
  groupId,
  currentUserId,
  isOwner,
  emailConfigured,
  initialMembers,
  initialInvitations,
}: {
  groupId: string;
  currentUserId: string;
  isOwner: boolean;
  emailConfigured: boolean;
  initialMembers: MemberItem[];
  initialInvitations: PendingInvitationItem[];
}) {
  const router = useRouter();
  const [members, setMembers] = useState<MemberItem[]>(initialMembers);
  const [invitations, setInvitations] = useState<PendingInvitationItem[]>(initialInvitations);
  const [email, setEmail] = useState("");
  const [historyAccess, setHistoryAccess] = useState<"from_join" | "all_history">("from_join");
  const [busy, setBusy] = useState(false);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function refreshMembers() {
    const res = await fetch(`/api/v1/groups/${groupId}/members`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { members: MemberItem[]; pendingInvitations: PendingInvitationItem[] };
    setMembers(data.members);
    setInvitations(data.pendingInvitations);
    router.refresh();
  }

  async function handleInvite(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/members/invitations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, historyAccess }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; emailStatus?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not send invitation.");
      setEmail("");
      setNotice(
        data.emailStatus === "sent"
          ? "Invitation emailed (expires in 24 hours)."
          : "Invitation queued in the encrypted local outbox (run `npm run dev:outbox` in your terminal to view the invite link).",
      );
      await refreshMembers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(member: MemberItem) {
    const confirmed = window.confirm(
      `Remove ${member.displayName} from this group? They will lose future access immediately, but content already downloaded on their devices cannot be remotely erased.`,
    );
    if (!confirmed) return;

    setActionKey(`remove:${member.userId}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/members/${member.userId}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not remove member.");
      setNotice(`${member.displayName} was removed and their Matrix access was revoked.`);
      await refreshMembers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove member.");
    } finally {
      setActionKey(null);
    }
  }

  async function handleMemberUpdate(
    member: MemberItem,
    patch: { role?: "admin" | "member"; historyAccess?: "from_join" | "all_history" },
  ) {
    setActionKey(`update:${member.userId}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/members/${member.userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not update member.");
      setNotice(`Updated ${member.displayName}.`);
      await refreshMembers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update member.");
    } finally {
      setActionKey(null);
    }
  }

  async function handleRevokeInvitation(invitation: PendingInvitationItem) {
    setActionKey(`revoke-invite:${invitation.id}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/invitations/${invitation.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not revoke invitation.");
      setNotice(`Revoked invitation for ${invitation.email}.`);
      await refreshMembers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke invitation.");
    } finally {
      setActionKey(null);
    }
  }

  return (
    <section className="feature" style={{ marginTop: 20, display: "grid", gap: 16 }}>
      <div>
        <h2 style={{ margin: 0 }}>Members</h2>
        <p style={{ marginTop: 4, fontSize: 13 }}>
          {members.length} / 100 active {members.length === 1 ? "member" : "members"}
        </p>
      </div>

      {error && <p role="alert" className="form-error" style={{ margin: 0 }}>{error}</p>}
      {notice && <p role="status" style={{ margin: 0, color: "#116b4b", fontSize: 13 }}>{notice}</p>}

      <div style={{ display: "grid", gap: 10 }}>
        {members.map((member) => {
          const memberBusy = actionKey === `remove:${member.userId}` || actionKey === `update:${member.userId}`;
          return (
            <div
              key={member.userId}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                padding: "10px 12px",
                border: "1px solid var(--line)",
                borderRadius: 12,
              }}
            >
              <div>
                <strong style={{ fontSize: 14 }}>
                  {member.displayName}
                  {member.userId === currentUserId ? " (you)" : ""}
                </strong>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                  Role: {member.role}
                  {member.historyAccess ? ` · History: ${member.historyAccess === "all_history" ? "All history" : "From join"}` : ""}
                </div>
              </div>
              {isOwner && member.role !== "owner" && member.userId !== currentUserId && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <select
                    aria-label={`History access for ${member.displayName}`}
                    value={member.historyAccess ?? "from_join"}
                    disabled={memberBusy}
                    onChange={(e) => handleMemberUpdate(member, { historyAccess: e.target.value as "from_join" | "all_history" })}
                    style={{ padding: "6px 8px", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12, background: "white" }}
                  >
                    <option value="from_join">From join</option>
                    <option value="all_history">All history</option>
                  </select>
                  <button
                    className="button secondary"
                    type="button"
                    disabled={memberBusy}
                    onClick={() => handleMemberUpdate(member, { role: member.role === "admin" ? "member" : "admin" })}
                    style={{ padding: "6px 12px", fontSize: 12 }}
                  >
                    {member.role === "admin" ? "Demote" : "Make admin"}
                  </button>
                  <button
                    className="button secondary"
                    type="button"
                    disabled={memberBusy}
                    onClick={() => handleRemove(member)}
                    style={{ padding: "6px 12px", fontSize: 12 }}
                  >
                    {actionKey === `remove:${member.userId}` ? "Removing…" : "Remove"}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isOwner && (
        <>
          <form className="group-form" style={{ marginTop: 4, borderTop: "1px solid var(--line)", paddingTop: 16 }} onSubmit={handleInvite}>
            <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>Invite member</h3>
            <label>
              Google email address
              <input
                type="email"
                required
                placeholder="member@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              History access
              <select
                value={historyAccess}
                onChange={(e) => setHistoryAccess(e.target.value as "from_join" | "all_history")}
              >
                <option value="from_join">From join only (new messages onward)</option>
                <option value="all_history">All prior group history (requires verified key share)</option>
              </select>
            </label>
            {!emailConfigured && (
              <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--muted)" }}>
                No <code>RESEND_API_KEY</code> is configured locally — invite links are encrypted in <code>email_deliveries</code> (view via <code>npm run dev:outbox</code>).
              </p>
            )}
            <button className="button form-submit" type="submit" disabled={busy}>
              {busy ? "Inviting…" : "Send invitation"}
            </button>
          </form>

          {invitations.length > 0 && (
            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14, display: "grid", gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>Pending invitations</h3>
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12, color: "var(--muted)" }}
                >
                  <div>
                    <strong style={{ color: "var(--ink)" }}>{inv.email}</strong> ·{" "}
                    {inv.historyAccess === "all_history" ? "All history" : "From join"} · expires{" "}
                    {new Date(inv.expiresAt).toLocaleString()}
                  </div>
                  <button
                    className="button secondary"
                    type="button"
                    disabled={actionKey === `revoke-invite:${inv.id}`}
                    onClick={() => handleRevokeInvitation(inv)}
                    style={{ padding: "4px 10px", fontSize: 11 }}
                  >
                    {actionKey === `revoke-invite:${inv.id}` ? "Revoking…" : "Revoke"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
