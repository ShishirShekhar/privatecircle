import Link from "next/link";

const features = [
  { icon: "01", title: "Your circle stays private", text: "Group owners decide who can join. A shared daily code never overrides membership or a removal." },
  { icon: "02", title: "Encrypted on your device", text: "Conversation content is designed to be encrypted before it leaves your browser. Device setup is required before chat." },
  { icon: "03", title: "A fresh check each day", text: "Every group gets a different daily code, shared by its owner or admins through a separate channel." },
];

export default function HomePage() {
  return (
    <main className="shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="PrivateCircle home"><span className="brand-mark">PC</span>privatecircle</Link>
        <nav className="toplinks" aria-label="Main navigation">
          <Link href="/security">Security</Link>
          <a href="#privacy">Privacy</a>
          <a href="#how">How it works</a>
          <a className="button" href="/auth/google/start">Sign in with Google</a>
        </nav>
      </header>

      <section className="hero">
        <div>
          <span className="eyebrow"><span aria-hidden="true">●</span> Private by design</span>
          <h1>Good conversations stay in your circle.</h1>
          <p>PrivateCircle gives your group a quiet, secure place to talk. Your owner controls membership, and a fresh group code helps keep daily access in the right hands.</p>
          <div className="hero-actions">
            <a className="button" href="/auth/google/start">Continue with Google&nbsp; →</a>
            <a className="button secondary" href="#how">See how it works</a>
          </div>
          <div className="fineprint">No separate password account. Group access is checked on every device.</div>
        </div>

        <div className="preview" aria-label="Illustration of an encrypted group conversation">
          <div className="chat-card">
            <div className="chat-head">
              <div className="avatar">W</div>
              <div><div className="chat-title">Weekend plans</div><div className="chat-sub">8 members · daily access enabled</div></div>
              <span className="lock" aria-label="Encryption indicator">⌑</span>
            </div>
            <div className="bubble">I found a little place by the lake. Should we go early?</div>
            <div className="bubble mine">That sounds perfect 🌿</div>
            <div className="bubble">I’m in. I’ll bring coffee.</div>
          </div>
          <div className="code-card"><div><div className="code-label">TODAY’S GROUP ACCESS</div><div className="code-value">•••• · •••• · ••••</div></div><div className="code-state">Rotates daily</div></div>
        </div>
      </section>

      <section className="features" id="how" aria-label="How PrivateCircle works">
        {features.map((feature) => <article className="feature" key={feature.title}><div className="feature-icon">{feature.icon}</div><h3>{feature.title}</h3><p>{feature.text}</p></article>)}
      </section>

      <aside className="security-note" id="privacy"><strong>Security note:</strong> end-to-end encryption is only shown as active after device setup succeeds. A daily code cannot erase messages or keys already received by a device. PrivateCircle is in development; its security claims remain subject to implementation and verification.</aside>
      <footer className="footer"><span>© 2026 PrivateCircle</span><span><Link href="/security">Security model</Link> · Built for the conversations that matter.</span></footer>
    </main>
  );
}
