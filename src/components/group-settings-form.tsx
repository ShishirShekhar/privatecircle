"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type TransferCandidate = { userId: string; displayName: string; role: "admin" | "member" };

type Props = {
  groupId: string;
  initialName: string;
  initialDescription: string;
  initialTimezone: string;
  initialAvatarKind: "leaf" | "sun" | "moon" | "spark";
  status: "active" | "deletion_pending" | "deleted";
  restoreUntil: string | null;
  transferCandidates: TransferCandidate[];
};

export function GroupSettingsForm(props: Props) {
  const router = useRouter();
  const [name, setName] = useState(props.initialName);
  const [description, setDescription] = useState(props.initialDescription);
  const [timezone, setTimezone] = useState(props.initialTimezone);
  const [avatarKind, setAvatarKind] = useState(props.initialAvatarKind);
  const [confirmName, setConfirmName] = useState("");
  const [transferTargetId, setTransferTargetId] = useState(props.transferCandidates[0]?.userId ?? "");
  const [transferConfirmName, setTransferConfirmName] = useState("");
  const [busy, setBusy] = useState<"save" | "delete" | "restore" | "transfer" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${props.groupId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, description, timezone, avatarKind }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not save group settings.");
      setNotice("Group settings saved.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save group settings.");
    } finally {
      setBusy(null);
    }
  }

  async function initiateDelete(event: React.FormEvent) {
    event.preventDefault();
    setBusy("delete");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${props.groupId}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmName }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; restoreUntil?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not start group deletion.");
      setConfirmName("");
      setNotice(
        data.restoreUntil
          ? `Group access disabled. You can restore it until ${new Date(data.restoreUntil).toLocaleString()}.`
          : "Group access disabled and scheduled for deletion.",
      );
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start group deletion.");
    } finally {
      setBusy(null);
    }
  }

  async function restoreGroup() {
    setBusy("restore");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${props.groupId}/restore`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not restore group.");
      setNotice("Group restored. Members must re-validate today's daily code to access chat.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore group.");
    } finally {
      setBusy(null);
    }
  }

  async function transferOwnership(event: React.FormEvent) {
    event.preventDefault();
    if (!transferTargetId) return;
    setBusy("transfer");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/groups/${props.groupId}/ownership-transfer`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetUserId: transferTargetId, confirmName: transferConfirmName }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not transfer ownership.");
      router.push(`/groups/${props.groupId}`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not transfer ownership.");
      setBusy(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && <p role="alert" className="form-error" style={{ margin: 0 }}>{error}</p>}
      {notice && <p role="status" style={{ margin: 0, color: "#116b4b", fontSize: 13 }}>{notice}</p>}

      {props.status === "deletion_pending" && (
        <section className="security-note" style={{ margin: 0, display: "grid", gap: 12 }}>
          <div>
            <strong>This group is scheduled for deletion.</strong>
            <br />
            Access is currently shut off for all devices.{" "}
            {props.restoreUntil
              ? `You can restore it until ${new Date(props.restoreUntil).toLocaleString()}.`
              : "Restore window information is unavailable."}
          </div>
          <div>
            <button className="button" type="button" disabled={busy === "restore"} onClick={restoreGroup}>
              {busy === "restore" ? "Restoring…" : "Restore group"}
            </button>
          </div>
        </section>
      )}

      {props.status === "deleted" && (
        <section className="security-note" style={{ margin: 0 }}>
          <strong>This group has been permanently deleted.</strong>
        </section>
      )}

      {props.status === "active" && (
        <>
          <form className="group-form feature" style={{ marginTop: 0 }} onSubmit={saveSettings}>
            <h2 style={{ margin: "0 0 8px" }}>General settings</h2>
            <label>
              Group name
              <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} />
            </label>
            <label>
              Description <span className="optional">Optional</span>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} rows={3} />
            </label>
            <label>
              Timezone
              <select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                <option value="Asia/Kolkata">India Standard Time · Asia/Kolkata</option>
                <option value="Asia/Dubai">Gulf Standard Time · Asia/Dubai</option>
                <option value="Europe/London">United Kingdom · Europe/London</option>
                <option value="America/New_York">Eastern Time · America/New_York</option>
                <option value="America/Los_Angeles">Pacific Time · America/Los_Angeles</option>
                <option value="UTC">UTC</option>
              </select>
            </label>
            <label>
              Group icon
              <select value={avatarKind} onChange={(e) => setAvatarKind(e.target.value as Props["initialAvatarKind"])}>
                <option value="leaf">Leaf</option>
                <option value="sun">Sun</option>
                <option value="moon">Moon</option>
                <option value="spark">Spark</option>
              </select>
            </label>
            <button className="button form-submit" type="submit" disabled={busy === "save"}>
              {busy === "save" ? "Saving…" : "Save settings"}
            </button>
          </form>

          <form className="group-form feature" style={{ marginTop: 0 }} onSubmit={transferOwnership}>
            <h2 style={{ margin: "0 0 8px" }}>Transfer ownership</h2>
            {props.transferCandidates.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13 }}>Add at least one active member before transferring ownership.</p>
            ) : (
              <>
                <p style={{ margin: "0 0 12px", fontSize: 13 }}>
                  The selected member becomes the owner, and your role changes to admin.
                </p>
                <label>
                  New owner
                  <select value={transferTargetId} onChange={(e) => setTransferTargetId(e.target.value)} required>
                    {props.transferCandidates.map((c) => (
                      <option key={c.userId} value={c.userId}>
                        {c.displayName} ({c.role})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Type <strong>{props.initialName}</strong> to confirm transfer
                  <input
                    value={transferConfirmName}
                    onChange={(e) => setTransferConfirmName(e.target.value)}
                    placeholder={props.initialName}
                    required
                    autoComplete="off"
                  />
                </label>
                <button
                  className="button secondary form-submit"
                  type="submit"
                  disabled={busy === "transfer" || transferConfirmName.trim() !== props.initialName.trim()}
                >
                  {busy === "transfer" ? "Transferring…" : "Transfer ownership"}
                </button>
              </>
            )}
          </form>

          <form className="group-form security-note" style={{ margin: 0, maxWidth: "none" }} onSubmit={initiateDelete}>
            <h2 style={{ margin: "0 0 8px", color: "#8c2f2f" }}>Delete group</h2>
            <p style={{ margin: "0 0 12px", fontSize: 13 }}>
              Access shuts off immediately for all members and devices. You have <strong>14 days</strong> to restore the group before permanent deletion. Content already downloaded on devices cannot be remotely erased.
            </p>
            <label style={{ color: "#65552f" }}>
              Type <strong>{props.initialName}</strong> to confirm
              <input
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={props.initialName}
                required
                autoComplete="off"
              />
            </label>
            <button
              className="button form-submit"
              type="submit"
              disabled={busy === "delete" || confirmName.trim() !== props.initialName.trim()}
              style={{ background: "#a33737" }}
            >
              {busy === "delete" ? "Disabling group…" : "Delete group"}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
