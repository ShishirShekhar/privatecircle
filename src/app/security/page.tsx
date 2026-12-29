import Link from "next/link";

export default function SecurityPage() {
  return (
    <main className="form-page" style={{ width: "min(760px, 90vw)" }}>
      <Link href="/" className="back-link">← Back to PrivateCircle</Link>
      <span className="eyebrow">Security &amp; privacy</span>
      <h1>How PrivateCircle protects your circles</h1>
      <p className="form-intro" style={{ marginBottom: 24 }}>
        A plain-language summary of what is encrypted, what the server can see, and the real limits of a daily access code.
      </p>

      <div style={{ display: "grid", gap: 16 }}>
        <section className="feature">
          <h2>End-to-end encryption (Megolm / Olm)</h2>
          <p>
            Messages are encrypted on your device using Matrix&apos;s Rust/WASM cryptographic library before leaving your browser. Neither the application backend, the authorization gateway, Synapse, nor backups hold message decryption keys.
          </p>
        </section>

        <section className="feature">
          <h2>Per-group, per-device isolation</h2>
          <p>
            Each group membership uses its own opaque Matrix user identity, and each browser device uses its own Matrix device and isolated IndexedDB crypto store. Short-lived gateway credentials stay in browser memory only and are checked against PostgreSQL on every Matrix request.
          </p>
        </section>

        <section className="feature">
          <h2>Daily group access code limits</h2>
          <p>
            The daily code is an <strong>access gate</strong>, not an encryption key. It expires at local midnight in the group&apos;s timezone and is emailed only to the owner and active admins. It blocks unvalidated devices from fetching new traffic — it cannot erase messages already downloaded, copied, or screenshotted on a device.
          </p>
        </section>

        <section className="feature">
          <h2>Metadata visible to the server</h2>
          <p>
            The server can see account identifiers, verified Google email addresses, device labels/IDs, IP addresses, group memberships, roles, sender IDs, timestamps, event types/sizes, online presence, typing indicators, and read receipts. Presence and read receipts are always enabled in v1. Message bodies and encryption keys remain client-side ciphertext only.
          </p>
        </section>

        <section className="feature">
          <h2>Lost devices, history, and deletion</h2>
          <p>
            New browser devices require approval from an existing verified device (or your recovery key for backup). Removed members immediately lose future access, though prior local copies cannot be recalled. Inactive groups warn at day 30, lock at day 45, stay restorable for 14 days, and are permanently deleted at day 59. Deleted records expire from backups within 30 days after deletion starts.
          </p>
        </section>
      </div>
    </main>
  );
}
