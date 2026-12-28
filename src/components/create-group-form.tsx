"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function CreateGroupForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(formData: FormData) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/groups", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: formData.get("name"), description: formData.get("description"), timezone: formData.get("timezone"), avatarKind: formData.get("avatarKind") }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "We could not create the group.");
      router.push(`/groups/${result.group.id}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "We could not create the group."); setBusy(false); }
  }
  return <form className="group-form" action={submit}>
    <label>Group name<input name="name" required minLength={2} maxLength={80} placeholder="e.g. Weekend plans" /></label>
    <label>Description <span className="optional">Optional</span><textarea name="description" maxLength={300} placeholder="What brings your circle together?" rows={3} /></label>
    <label>Timezone<select name="timezone" defaultValue="Asia/Kolkata"><option value="Asia/Kolkata">India Standard Time · Asia/Kolkata</option><option value="Asia/Dubai">Gulf Standard Time · Asia/Dubai</option><option value="Europe/London">United Kingdom · Europe/London</option><option value="America/New_York">Eastern Time · America/New_York</option><option value="America/Los_Angeles">Pacific Time · America/Los_Angeles</option><option value="UTC">UTC</option></select></label>
    <label>Group icon<select name="avatarKind"><option value="leaf">Leaf</option><option value="sun">Sun</option><option value="moon">Moon</option><option value="spark">Spark</option></select></label>
    <div className="form-callout">The daily code will be emailed to you. You’ll share it with members through a separate channel.</div>
    {error && <p role="alert" className="form-error">{error}</p>}
    <button className="button form-submit" disabled={busy}>{busy ? "Creating…" : "Create group"}</button>
  </form>;
}
