import { useCallback, useEffect, useRef, useState } from "react";
import { adminAPI, SignedOut, type AdminPost, type AdminSettings, type Overview } from "../lib/api.ts";
import { compact, formatDuration } from "../lib/links.ts";
import { adminToken, setAdminToken } from "../lib/store.ts";
import { Sparkle, Upload } from "../icons.tsx";
import "./admin.css";

/** The admin panel, at /aaravos. The first visit creates the password and PIN; after that, both are needed. */
export default function Admin() {
  const [signedIn, setSignedIn] = useState(!!adminToken());
  return signedIn ? <Dashboard onSignOut={() => { setAdminToken(null); setSignedIn(false); }} /> : <Gate onDone={() => setSignedIn(true)} />;
}

function Gate({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"loading" | "setup" | "login">("loading");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminAPI.status().then((s) => setMode(s.setup_needed ? "setup" : "login")).catch((e) => { setMode("login"); setError((e as Error).message); });
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === "setup") {
      if (password.length < 10) return setError("Use a password of at least 10 characters.");
      if (password !== confirmPassword) return setError("The passwords don't match.");
      if (!/^\d{4,8}$/.test(pin)) return setError("Use a PIN of 4 to 8 digits.");
      if (pin !== confirmPin) return setError("The PINs don't match.");
    }
    setBusy(true);
    try {
      if (mode === "setup") await adminAPI.setup(password, pin);
      else await adminAPI.login(password, pin);
      onDone();
    } catch (err) {
      const message = (err as Error).message;
      if (/already set up/i.test(message)) setMode("login");
      if (/isn't set up/i.test(message)) setMode("setup");
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  const pinProps = { inputMode: "numeric" as const, pattern: "[0-9]*", maxLength: 8, autoComplete: "off" };
  if (mode === "loading") return <div className="center"><div className="loader" aria-label="Loading" /></div>;
  return (
    <div className="admin">
      <form className="login" onSubmit={submit}>
        <p className="eyebrow">Delicious</p>
        <h1 style={{ margin: "0 0 4px" }}>{mode === "setup" ? "Create admin login" : "Admin"}</h1>
        {mode === "setup" && <p className="hint" style={{ margin: "0 0 8px" }}>This is the first visit, so choose the password and PIN that will protect this panel. Only you will know them.</p>}
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete={mode === "setup" ? "new-password" : "current-password"} aria-label="Password" autoFocus />
        {mode === "setup" && <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Repeat password" autoComplete="new-password" aria-label="Repeat password" />}
        <input type="password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="PIN" aria-label="PIN" {...pinProps} />
        {mode === "setup" && <input type="password" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ""))} placeholder="Repeat PIN" aria-label="Repeat PIN" {...pinProps} />}
        <button className="pill" disabled={busy || !password || !pin}>{busy ? (mode === "setup" ? "Creating…" : "Signing in…") : mode === "setup" ? "Create login" : "Sign in"}</button>
        {error && <p className="error" role="alert">{error}</p>}
        <a className="hint" href="/">Back to the feed</a>
      </form>
    </div>
  );
}

const FILTERS: { label: string; status?: string }[] = [
  { label: "All" },
  { label: "Videos", status: "ready" },
  { label: "Images", status: "imaged,animating" },
  { label: "In queue", status: "queued,imaging" },
  { label: "Failed", status: "failed" },
];

function Dashboard({ onSignOut }: { onSignOut: () => void }) {
  const [days, setDays] = useState(14);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [posts, setPosts] = useState<AdminPost[]>([]);
  const [filter, setFilter] = useState(0);
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const say = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(null), 3200);
  };
  const guard = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof SignedOut) onSignOut();
      else say((e as Error).message);
    }
  }, [onSignOut]);

  const refresh = useCallback(async () => {
    await guard(async () => {
      const [o, p] = await Promise.all([adminAPI.overview(days), adminAPI.posts(FILTERS[filter].status)]);
      setOverview(o);
      setPosts(p.posts);
    });
  }, [days, filter, guard]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const t = setInterval(refresh, 30_000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => { guard(adminAPI.settings).then((s) => s && setSettings(s)); }, [guard]);

  const upload = useCallback(async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return say("Drop image files (JPG, PNG or WebP).");
    setBusy("upload");
    const res = await guard(() => adminAPI.upload(images));
    setBusy(null);
    if (res) {
      say(`${res.created.length} added${res.skipped.length ? `, ${res.skipped.length} skipped` : ""}. Each becomes a new character in that scene within a few minutes.`);
      refresh();
    }
  }, [guard, refresh]);

  // Drop images anywhere on the page.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; setDragging(true); };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) setDragging(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      upload(Array.from(e.dataTransfer?.files ?? []));
    };
    const paste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) upload(files);
    };
    addEventListener("dragenter", enter);
    addEventListener("dragover", over);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    addEventListener("paste", paste);
    return () => {
      removeEventListener("dragenter", enter);
      removeEventListener("dragover", over);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
      removeEventListener("paste", paste);
    };
  }, [upload]);

  async function generate() {
    setBusy("generate");
    const r = await guard(adminAPI.generate);
    setBusy(null);
    if (r) {
      say(r.imaged ? "Made a new post." : r.paused ? "Generation is paused." : "Nothing new this round: the daily limit may be reached, or a post is already being made.");
      refresh();
    }
  }

  async function saveSettings(change: Partial<AdminSettings>) {
    const s = await guard(() => adminAPI.saveSettings(change));
    if (s) {
      setSettings(s);
      say("Saved.");
    }
  }

  async function act(p: AdminPost, action: "hide" | "show" | "retry" | "retry_video" | "delete") {
    if (action === "delete" && !confirm("Delete this post and its files?")) return;
    await guard(async () => {
      if (action === "delete") await adminAPI.remove(p.id);
      else if (action === "retry") await adminAPI.update(p.id, { retry: true });
      else if (action === "retry_video") await adminAPI.update(p.id, { retry_video: true });
      else await adminAPI.update(p.id, { published: action === "show" });
    });
    refresh();
  }

  const t = overview?.totals;
  const pipeline = overview?.pipeline ?? {};
  return (
    <div className="admin">
      <header>
        <div className="grow">
          <p className="eyebrow">Delicious</p>
          <h1>Admin</h1>
        </div>
        <button className="pill small ghost" onClick={() => fileInput.current?.click()} disabled={busy === "upload"}>
          <Upload style={{ width: 18, height: 18 }} /> {busy === "upload" ? "Uploading…" : "Upload images"}
        </button>
        <button className="pill small" onClick={generate} disabled={busy === "generate"}>
          <Sparkle style={{ width: 18, height: 18 }} /> {busy === "generate" ? "Making…" : "Make one now"}
        </button>
        <a className="pill small ghost" href="/">Feed</a>
        <button className="pill small ghost" onClick={onSignOut}>Sign out</button>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </header>
      <p className="hint" style={{ marginTop: -12 }}>Drop images anywhere on this page (or paste them). Each upload keeps the setting, outfit, pose and lighting; the character is always new and fictional, and photos where anyone could be under 18 are skipped.</p>

      <section>
        <div className="eyebrow">
          Engagement
          <span className="segmented glass" role="group" aria-label="Period">
            {[7, 14, 30, 90].map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d}d</button>)}
          </span>
        </div>
        <div className="tiles">
          <Tile label="Views" value={t ? compact(t.views) : "–"} />
          <Tile label="Viewers" value={t ? compact(t.viewers) : "–"} />
          <Tile label="Watch time" value={t ? formatDuration(t.watch_ms) : "–"} />
          <Tile label="Avg. per view" value={t && t.views ? formatDuration(t.watch_ms / t.views) : "–"} />
          <Tile label="Completions" value={t ? compact(t.completes) : "–"} />
          <Tile label="Likes" value={t ? compact(Math.max(0, t.likes)) : "–"} />
          <Tile label="Shares" value={t ? compact(t.shares) : "–"} />
          <Tile label="Voice plays" value={t ? compact(t.audio) : "–"} />
        </div>
        {overview && <DailyChart daily={overview.daily} days={days} />}
        {overview && (
          <div className="chips" style={{ marginTop: 12 }}>
            {Object.entries(overview.platforms).map(([k, n]) => <span key={k} className="chip">{k === "ios" ? "iPhone" : k === "web" ? "Web" : k} viewers <b>{n}</b></span>)}
          </div>
        )}
      </section>

      <section>
        <div className="eyebrow">Pipeline</div>
        <div className="chips">
          <span className="chip">Made today <b>{overview?.created_today ?? "–"}</b>{settings ? <> of {settings.daily_cap}</> : null}</span>
          <span className="chip">Videos <b>{pipeline.ready ?? 0}</b></span>
          <span className="chip">Images waiting for video <b>{(pipeline.imaged ?? 0) + (pipeline.animating ?? 0)}</b></span>
          <span className="chip">In queue <b>{(pipeline.queued ?? 0) + (pipeline.imaging ?? 0)}</b></span>
          <span className="chip">Failed <b>{pipeline.failed ?? 0}</b></span>
        </div>
      </section>

      {settings && (
        <section>
          <div className="eyebrow">Feed settings</div>
          <div className="settings-grid">
            <div className="glass row" style={{ minHeight: 0 }}>
              <div className="label"><b id="gen-label">Generating</b><small>{settings.paused ? "Paused: no new posts or videos are made." : "New posts are made automatically."}</small></div>
              <button className="switch" role="switch" aria-checked={!settings.paused} aria-labelledby="gen-label" onClick={() => saveSettings({ paused: !settings.paused })} />
            </div>
            <label className="glass">
              <span className="eyebrow">Posts per day</span>
              <input type="number" min={0} max={500} defaultValue={settings.daily_cap} onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n !== settings.daily_cap) saveSettings({ daily_cap: n }); }} />
            </label>
            <label className="glass">
              <span className="eyebrow">ElevenLabs voice ID</span>
              <input type="text" defaultValue={settings.voice_id} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== settings.voice_id) saveSettings({ voice_id: v }); }} />
            </label>
          </div>
        </section>
      )}

      {settings && (
        <section>
          <div className="eyebrow">Video subscription</div>
          <div className="settings-grid">
            <div className="glass row" style={{ minHeight: 0 }}>
              <div className="label">
                <b id="paywall-label">Paywall</b>
                <small>{settings.paywall_enabled ? "On: tapping play on a still asks for a subscription, paid in USDC on Solana." : "Off: everyone sees videos for free."}</small>
              </div>
              <button className="switch" role="switch" aria-checked={!!settings.paywall_enabled} aria-labelledby="paywall-label" onClick={() => saveSettings({ paywall_enabled: !settings.paywall_enabled })} />
            </div>
            <label className="glass">
              <span className="eyebrow">Price for 30 days (USDC)</span>
              <input type="number" min={0.1} step={0.01} defaultValue={settings.sub_price_usdc ?? 0.99} onBlur={(e) => { const n = Number(e.target.value); if (n >= 0.1 && n !== settings.sub_price_usdc) saveSettings({ sub_price_usdc: n }); }} />
            </label>
            <label className="glass">
              <span className="eyebrow">Your Solana wallet (receives payments)</span>
              <input type="text" spellCheck={false} defaultValue={settings.wallet_address ?? ""} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== settings.wallet_address) saveSettings({ wallet_address: v }); }} />
            </label>
          </div>
        </section>
      )}

      <section>
        <div className="eyebrow">
          Posts
          <span className="segmented glass" role="group" aria-label="Filter posts">
            {FILTERS.map((f, i) => <button key={f.label} aria-pressed={filter === i} onClick={() => setFilter(i)}>{f.label}</button>)}
          </span>
        </div>
        {posts.length ? (
          <div className="posts">{posts.map((p) => <PostCard key={p.id} post={p} onAction={(a) => act(p, a)} />)}</div>
        ) : (
          <p className="hint">Nothing here yet.</p>
        )}
      </section>

      {dragging && (
        <div className="drop"><div><Upload /><p>Drop to add to the feed</p><span className="hint">JPG, PNG or WebP, up to 20 MB each</span></div></div>
      )}
      {toast && <div className="toast blur" role="status">{toast}</div>}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return <div className="glass tile"><div className="eyebrow">{label}</div><div className="v">{value}</div></div>;
}

/** Views per day: one series, so no legend; hover a bar for the numbers, or open the table. */
function DailyChart({ daily, days }: { daily: Overview["daily"]; days: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const series = Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.now() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return byDay.get(d) ?? { day: d, views: 0, viewers: 0, likes: 0, watch_ms: 0 };
  });
  const max = Math.max(1, ...series.map((d) => d.views));
  const W = 1000, H = 180, gap = 2, bw = W / series.length;
  const label = (day: string) => new Date(day + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <div className="glass chart" style={{ marginTop: 12 }}>
      <div className="eyebrow" style={{ marginBottom: 12 }}>Views per day</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Views per day for the last ${days} days`} onMouseLeave={() => setHover(null)}>
        {[0.5, 1].map((f) => <line key={f} x1={0} x2={W} y1={H - f * H} y2={H - f * H} stroke="rgba(255,255,255,0.08)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        <line x1={0} x2={W} y1={H} y2={H} stroke="rgba(255,255,255,0.18)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {series.map((d, i) => {
          const h = (d.views / max) * (H - 4);
          const x = i * bw + gap / 2;
          const w = Math.max(1, bw - gap);
          const r = Math.min(4, w / 2, h);
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)}>
              <rect x={i * bw} y={0} width={bw} height={H} fill="transparent" />
              {h > 0 && <path d={`M${x},${H} V${H - h + r} Q${x},${H - h} ${x + r},${H - h} H${x + w - r} Q${x + w},${H - h} ${x + w},${H - h + r} V${H} Z`} fill={hover === i ? "#fff" : "rgba(255,255,255,0.78)"} />}
            </g>
          );
        })}
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--tertiary)", marginTop: 8 }}>
        <span>{label(series[0].day)}</span><span>Peak {compact(max)}</span><span>{label(series[series.length - 1].day)}</span>
      </div>
      {hover != null && (
        <div className="tip blur" style={{ left: `${((hover + 0.5) / series.length) * 100}%`, top: 40 }}>
          <b>{label(series[hover].day)}</b> · {series[hover].views} views · {series[hover].viewers} viewers · {series[hover].likes} likes
        </div>
      )}
      <button className="table-toggle" onClick={() => setTable(!table)}>{table ? "Hide table" : "Show as table"}</button>
      {table && (
        <table className="data">
          <thead><tr><th>Day</th><th>Views</th><th>Viewers</th><th>Likes</th><th>Watch time</th></tr></thead>
          <tbody>{[...series].reverse().map((d) => <tr key={d.day}><td>{label(d.day)}</td><td>{d.views}</td><td>{d.viewers}</td><td>{d.likes}</td><td>{formatDuration(d.watch_ms)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

const STATUS: Record<string, string> = { ready: "Video", imaged: "Image", animating: "Animating", queued: "Queued", imaging: "Drawing", failed: "Failed" };

function PostCard({ post, onAction }: { post: AdminPost; onAction: (a: "hide" | "show" | "retry" | "retry_video" | "delete") => void }) {
  const s = post.stats;
  return (
    <article className="glass post" style={{ opacity: post.published ? 1 : 0.55 }}>
      <div className="thumb">
        {post.video_url ? (
          <video src={post.video_url} poster={post.image_url ?? undefined} muted loop playsInline preload="none" onMouseEnter={(e) => e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} />
        ) : post.image_url ? <img src={post.image_url} alt="" loading="lazy" /> : <div className="placeholder-art"><Sparkle /></div>}
        <span className="chip">{STATUS[post.status] ?? post.status}{post.source === "upload" ? " · upload" : ""}{!post.published ? " · hidden" : ""}</span>
      </div>
      <div className="body">
        {post.caption && <div className="cap">{post.caption}</div>}
        <div className="stats">
          <span><b>{compact(s?.views ?? 0)}</b>views</span>
          <span><b>{compact(Math.max(0, s?.likes ?? 0))}</b>likes</span>
          <span><b>{formatDuration(s?.watch_ms ?? 0)}</b>watched</span>
          <span><b>{compact(s?.completes ?? 0)}</b>loops</span>
          <span><b>{compact(s?.shares ?? 0)}</b>shares</span>
          <span><b>{compact(s?.audio_plays ?? 0)}</b>voice</span>
        </div>
        {post.error && <div className="err">{post.error.replace(/^Error: /, "")}</div>}
        <div className="actions">
          {post.published ? <button className="pill ghost" onClick={() => onAction("hide")}>Hide</button> : <button className="pill ghost" onClick={() => onAction("show")}>Show</button>}
          {post.status === "failed" && <button className="pill ghost" onClick={() => onAction("retry")}>Retry</button>}
          {post.status === "imaged" && post.video_attempts > 0 && <button className="pill ghost" onClick={() => onAction("retry_video")}>Retry video</button>}
          <button className="pill danger" onClick={() => onAction("delete")}>Delete</button>
        </div>
      </div>
    </article>
  );
}
