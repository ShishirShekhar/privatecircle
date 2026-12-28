import { eq } from "drizzle-orm";
import Link from "next/link";
import { AcceptInvitationButton } from "@/components/accept-invitation-button";
import { getDb } from "@/lib/db";
import { groups, invitations } from "@/lib/db/schema";
import { hashInvitationToken } from "@/lib/invitations";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AcceptInvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await getSession();
  const db = getDb();
  const nowMs = new Date().getTime();

  const [invite] = await db
    .select({
      groupName: groups.name,
      historyAccess: invitations.historyAccess,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revokedAt: invitations.revokedAt,
    })
    .from(invitations)
    .innerJoin(groups, eq(groups.id, invitations.groupId))
    .where(eq(invitations.tokenHash, hashInvitationToken(token)))
    .limit(1);

  const expired = invite ? invite.expiresAt.getTime() <= nowMs : false;
  const unavailable = !invite || Boolean(invite.revokedAt) || Boolean(invite.acceptedAt) || expired;

  return (
    <main className="form-page">
      <Link href="/" className="back-link">← PrivateCircle home</Link>
      <span className="eyebrow">Group invitation</span>
      <h1>{invite ? invite.groupName : "Invitation unavailable"}</h1>

      {unavailable ? (
        <section className="status-callout">
          {!invite
            ? "This invitation link is invalid or could not be found."
            : invite.acceptedAt
              ? "This invitation has already been accepted."
              : invite.revokedAt
                ? "This invitation has been revoked."
                : "This invitation has expired (invitations are valid for 24 hours)."}
        </section>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          <section className="status-callout" style={{ margin: 0 }}>
            History permission chosen by owner:{" "}
            <strong>{invite.historyAccess === "all_history" ? "All prior group history" : "From join onward"}</strong>
            <br />
            Expires: {invite.expiresAt.toLocaleString()}
          </section>
          {session ? (
            <AcceptInvitationButton token={token} />
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              <p className="form-intro">Sign in with the invited Google email address to accept.</p>
              <a className="button" href="/auth/google/start">Sign in with Google</a>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
