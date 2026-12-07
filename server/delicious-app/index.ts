// delicious-app: the Delicious feed backend.
//   GET  /feed?limit=&device_id=&exclude=  posts ranked for this viewer from what they liked
//                                  (without device_id: newest first, paged with before=)
//   GET  /posts?ids=               posts by id, in that order (the Saved tab: your likes)
//   POST /events                   engagement events from the apps
//   POST /audio                    voice line for a post (generated on first request, then cached)
//   POST /tick                     one generation step (pg_cron, bearer = settings.cron_secret)
//   GET  /access?device_id=        paywall state for this device (on/off, subscribed until)
//   POST /pay                      a Solana Pay request (USDC to the owner's wallet) for 30 days of videos
//   GET  /pay/:id?device_id=       checks the blockchain for that payment
//   /admin/*                       admin API (first run creates the password + PIN; login → bearer token)
import { speak } from "./ai.ts";
import { insert, MEDIA_BUCKET, patch, publicURL, removeObjects, rest, rpc, settings, sha256, upload, UPLOAD_BUCKET } from "./db.ts";
import { tick } from "./generate.ts";
import { access, checkPayment, createPayment, isSolanaAddress, paywallOn } from "./pay.ts";
import { type Candidate, coEngagement, type Engagement, learn, type Popularity, publicTraits, rank, REPEAT_GAP, type Signal, type Traits } from "./recommend.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_TYPES = new Set(["view", "watch", "complete", "like", "unlike", "share", "not_interested"]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

type PostRow = {
  id: string;
  status: string;
  source: string;
  caption: string | null;
  voice_line: string | null;
  image_path: string | null;
  video_path: string | null;
  audio_path: string | null;
  published: boolean;
  error: string | null;
  created_at: string;
  ready_at: string | null;
  video_attempts: number;
};

type Stats = { post_id: string; views: number; viewers: number; watch_ms: number; completes: number; likes: number; shares: number; audio_plays: number };

async function statsFor(ids: string[]): Promise<Map<string, Stats>> {
  if (!ids.length) return new Map();
  const rows: Stats[] = await rest(`delicious_post_stats?post_id=in.(${ids.join(",")})`);
  return new Map(rows.map((r) => [r.post_id, r]));
}

/** `locked`: the paywall is on and this viewer hasn't paid, so videos show as their still with a play button. */
function publicPost(p: PostRow, s?: Stats, locked = false) {
  return {
    id: p.id,
    kind: p.video_path && !locked ? "video" : "image",
    video_url: locked ? null : publicURL(p.video_path),
    has_video: !!p.video_path,
    image_url: publicURL(p.image_path),
    caption: p.caption,
    has_voice: !!p.voice_line,
    likes: Math.max(0, Number(s?.likes ?? 0)),
    created_at: p.ready_at ?? p.created_at,
  };
}

// ---------- public ----------

const POST_COLUMNS = "id,status,source,caption,voice_line,image_path,video_path,audio_path,published,error,created_at,ready_at,video_attempts";
const VISIBLE = "published=eq.true&status=in.(imaged,animating,ready)&image_path=not.is.null";

async function feed(url: URL): Promise<Response> {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 12), 1), 30);
  const device = (url.searchParams.get("device_id") ?? "").slice(0, 64);
  if (device) return personalFeed(device, limit, url.searchParams.get("exclude") ?? "");

  const before = url.searchParams.get("before");
  let q = `delicious_posts?${VISIBLE}&order=ready_at.desc&limit=${limit}&select=${POST_COLUMNS}`;
  if (before && !Number.isNaN(Date.parse(before))) q += `&ready_at=lt.${encodeURIComponent(before)}`;
  const [posts, cfg]: [PostRow[], Record<string, unknown>] = await Promise.all([rest(q), settings()]);
  const stats = await statsFor(posts.map((p) => p.id));
  const items = posts.map((p) => publicPost(p, stats.get(p.id), paywallOn(cfg)));
  return json({ posts: items, next_before: posts.length === limit ? posts[posts.length - 1].ready_at : null });
}

/**
 * The feed for one viewer, TikTok-style. Everything they do builds a taste profile: likes, shares,
 * pressing to hear her voice, rewatches, "not interested", and passive watch time (leaving within
 * 3 seconds counts against a look). Recent behaviour counts most. Posts are scored on taste match,
 * popularity with everyone (new viewers start from what's popular) and freshness; seen posts and
 * posts already on the phone (`exclude`) are skipped; consecutive posts are kept different and
 * every fifth slot explores. Each post carries its traits and score so the app can re-rank the
 * next few instantly after every swipe.
 */
async function personalFeed(device: string, limit: number, excludeParam: string): Promise<Response> {
  // What's already on the phone, oldest first.
  const shown = excludeParam.split(",").filter((id) => UUID.test(id)).slice(-150);
  const exclude = new Set(shown);
  type Row = PostRow & { recipe: Traits | null };
  type History = { type: string; value_ms: number | null; duration_ms: number | null; post_id: string; created_at: string; delicious_posts: { recipe: Traits | null } | null };
  const cfg = await settings();
  const [posts, history, stats, engagement, acc]: [Row[], History[], (Popularity & { post_id: string })[], Engagement[], Awaited<ReturnType<typeof access>>] = await Promise.all([
    rest(`delicious_posts?${VISIBLE}&order=ready_at.desc&limit=400&select=${POST_COLUMNS},recipe`),
    rest(`delicious_events?device_id=eq.${encodeURIComponent(device)}&order=created_at.desc&limit=2000&select=type,value_ms,duration_ms,post_id,created_at,delicious_posts(recipe)`),
    rest("delicious_post_stats?select=post_id,views,likes,completes,shares,audio_plays,quick_skips,not_interested&limit=5000"),
    allEngagement(),
    access(device, cfg),
  ]);
  const locked = acc.paywall && !acc.subscribed;
  const signals: Signal[] = history.map((h) => ({ type: h.type, value_ms: h.value_ms, duration_ms: h.duration_ms, recipe: h.delicious_posts?.recipe, at: h.created_at }));
  const taste = learn(signals);
  const seen = new Set(history.filter((h) => h.type === "view" || h.type === "not_interested").map((h) => h.post_id));
  const recent = history.filter((h) => h.type === "view").slice(0, 2).reverse().map((h) => h.delicious_posts?.recipe ?? {});
  // When each seen post was last on screen (history is newest first, so the first time wins).
  const seenAt = new Map<string, number>();
  const seenCount = new Map<string, number>();
  for (const h of history) {
    if (h.type !== "view") continue;
    if (!seenAt.has(h.post_id)) seenAt.set(h.post_id, Date.parse(h.created_at));
    seenCount.set(h.post_id, (seenCount.get(h.post_id) ?? 0) + 1);
  }
  const popularity = new Map(stats.map((s) => [s.post_id, s]));
  // "People who liked this also liked that", from everyone's engagement (X's SimClusters idea).
  const mine = new Map(engagement.filter((e) => e.device_id === device).map((e) => [e.post_id, e.weight]));
  const co = coEngagement(engagement, mine);
  // Feedback fatigue: look-alikes of "not interested" posts are held back, fading over two weeks.
  const dismissed = history.filter((h) => h.type === "not_interested").map((h) => ({ recipe: h.delicious_posts?.recipe ?? null, at: h.created_at }));
  // The feed never ends: once nothing new is left, earlier posts come round again, best taste
  // match first, from the half seen longest ago (so it cycles through everything instead of
  // looping the same favourites) and never the last few on screen.
  let pool = posts.filter((p) => !exclude.has(p.id));
  if (pool.length < limit) {
    const recent = new Set(shown.slice(-Math.max(REPEAT_GAP, Math.floor(posts.length / 2))));
    const older = posts.filter((p) => !recent.has(p.id));
    const lastFew = new Set(shown.slice(-REPEAT_GAP));
    pool = older.length ? older : posts.filter((p) => !lastFew.has(p.id));
  }
  const candidates = pool.map((p) => ({ ...p, at: p.ready_at ?? p.created_at }));
  const page = rank<Row & Candidate>(candidates, taste, seen, device, { popularity, recent, co, dismissed, seenAt, seenCount, jitter: Math.random }).slice(0, limit);
  const items = page.map((p) => ({
    ...publicPost(p, popularity.get(p.id) as Stats | undefined, locked),
    traits: publicTraits(p.recipe),
    score: Math.round(p.score * 1000) / 1000,
  }));
  // next_before is just a "there is more" marker: always, unless there are no posts at all yet.
  return json({ posts: items, next_before: page.length ? "more" : null, access: acc });
}

/** Net positive engagement per device and post (last 60 days), read in pages of 1000. */
async function allEngagement(): Promise<Engagement[]> {
  const out: Engagement[] = [];
  for (let offset = 0; offset < 20_000; offset += 1000) {
    const page: Engagement[] = await rest(`delicious_engagement?select=device_id,post_id,weight&order=device_id,post_id&limit=1000&offset=${offset}`);
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

async function postsByID(url: URL): Promise<Response> {
  const ids = (url.searchParams.get("ids") ?? "").split(",").filter((id) => UUID.test(id)).slice(0, 200);
  if (!ids.length) return json({ posts: [] });
  const device = (url.searchParams.get("device_id") ?? "").slice(0, 64);
  const [rows, acc]: [PostRow[], Awaited<ReturnType<typeof access>>] = await Promise.all([
    rest(`delicious_posts?id=in.(${ids.join(",")})&${VISIBLE}&select=${POST_COLUMNS}`),
    settings().then((cfg) => access(device, cfg)),
  ]);
  const locked = acc.paywall && !acc.subscribed;
  const stats = await statsFor(rows.map((p) => p.id));
  const byID = new Map(rows.map((p) => [p.id, p]));
  return json({ posts: ids.map((id) => byID.get(id)).filter((p): p is PostRow => !!p).map((p) => publicPost(p, stats.get(p.id), locked)), access: acc });
}

async function events(req: Request): Promise<Response> {
  const body = await req.json().catch(() => null);
  const device = String(body?.device_id ?? "").slice(0, 64);
  const platform = ["ios", "web"].includes(body?.platform) ? body.platform : "unknown";
  if (!device) return json({ error: "device_id required" }, 400);
  const list: unknown[] = Array.isArray(body?.events) ? body.events.slice(0, 50) : [];
  const rows = list
    // deno-lint-ignore no-explicit-any
    .map((e: any) => ({
      post_id: String(e?.post_id ?? ""),
      type: String(e?.type ?? ""),
      value_ms: Number.isFinite(e?.value_ms) ? Math.max(0, Math.min(Math.round(e.value_ms), 3_600_000)) : null,
      duration_ms: Number.isFinite(e?.duration_ms) && e.duration_ms > 0 ? Math.min(Math.round(e.duration_ms), 600_000) : null,
    }))
    .filter((e) => UUID.test(e.post_id) && EVENT_TYPES.has(e.type))
    .map((e) => ({ ...e, device_id: device, platform }));
  if (rows.length) {
    try {
      await rest("delicious_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(rows) });
    } catch {
      // A deleted post makes the batch fail its foreign key; drop those and keep the rest.
      const ids = [...new Set(rows.map((r) => r.post_id))];
      const live: { id: string }[] = await rest(`delicious_posts?id=in.(${ids.join(",")})&select=id`);
      const ok = new Set(live.map((p) => p.id));
      const kept = rows.filter((r) => ok.has(r.post_id));
      if (kept.length) await rest("delicious_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(kept) });
    }
  }
  return json({ accepted: rows.length });
}

async function audio(req: Request): Promise<Response> {
  const body = await req.json().catch(() => null);
  const postId = String(body?.post_id ?? "");
  const device = String(body?.device_id ?? "").slice(0, 64);
  const platform = ["ios", "web"].includes(body?.platform) ? body.platform : "unknown";
  if (!UUID.test(postId) || !device) return json({ error: "post_id and device_id required" }, 400);

  const [post]: PostRow[] = await rest(`delicious_posts?id=eq.${postId}&select=id,voice_line,audio_path,published`);
  if (!post || !post.published || !post.voice_line) return json({ error: "No voice for this post" }, 404);

  if (!post.audio_path) {
    // Generation costs money: at most 40 new voice lines per device per day.
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const recent: unknown[] = await rest(`delicious_events?device_id=eq.${encodeURIComponent(device)}&type=eq.audio&created_at=gte.${since}&select=id&limit=41`);
    if (recent.length > 40) return json({ error: "Voice limit reached for today" }, 429);
    const cfg = await settings();
    const mp3 = await speak(String(cfg.voice_id ?? "WAhoMTNdLdMoq1j3wf3I"), post.voice_line);
    const path = `audio/${post.id}.mp3`;
    await upload(MEDIA_BUCKET, path, mp3, "audio/mpeg");
    await patch("delicious_posts", `id=eq.${post.id}`, { audio_path: path });
    post.audio_path = path;
  }
  await rest("delicious_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ post_id: post.id, device_id: device, platform, type: "audio" }),
  });
  return json({ url: publicURL(post.audio_path), text: post.voice_line });
}

// ---------- admin ----------

// Admin sign-in: a password and a PIN, both stored only as salted PBKDF2 hashes. The first visit
// creates them; after that, 5 wrong tries lock sign-in for 15 minutes.
const PBKDF2_ITERATIONS = 150_000;
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;

type Credentials = {
  password_hash: string;
  password_salt: string;
  pin_hash: string;
  pin_salt: string;
  iterations: number;
  failed_count: number;
  locked_until: string | null;
};

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

async function pbkdf2(secret: string, saltHex: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations }, key, 256);
  return hex(new Uint8Array(bits));
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function credentials(): Promise<Credentials | null> {
  const rows: Credentials[] = await rest("delicious_admin_credentials?id=eq.1&select=*");
  return rows[0] ?? null;
}

async function newSession(): Promise<Response> {
  const token = randomHex(32);
  await insert("delicious_admin_sessions", { token_hash: await sha256(token), expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString() });
  return json({ token });
}

function validPassword(p: string) {
  return p.length >= 10 && p.length <= 200;
}
const validPin = (p: string) => /^\d{4,8}$/.test(p);

async function adminStatus(): Promise<Response> {
  return json({ setup_needed: !(await credentials()) });
}

async function setup(req: Request): Promise<Response> {
  const body = await req.json().catch(() => null);
  const password = String(body?.password ?? "");
  const pin = String(body?.pin ?? "");
  if (!validPassword(password)) return json({ error: "Use a password of at least 10 characters." }, 400);
  if (!validPin(pin)) return json({ error: "Use a PIN of 4 to 8 digits." }, 400);
  if (await credentials()) return json({ error: "Admin is already set up. Sign in instead." }, 409);
  const password_salt = randomHex(16);
  const pin_salt = randomHex(16);
  try {
    // id is always 1, so a second setup racing this one fails on the primary key.
    await insert("delicious_admin_credentials", {
      id: 1,
      password_hash: await pbkdf2(password, password_salt, PBKDF2_ITERATIONS),
      password_salt,
      pin_hash: await pbkdf2(pin, pin_salt, PBKDF2_ITERATIONS),
      pin_salt,
      iterations: PBKDF2_ITERATIONS,
    });
  } catch {
    return json({ error: "Admin is already set up. Sign in instead." }, 409);
  }
  return newSession();
}

async function login(req: Request): Promise<Response> {
  const body = await req.json().catch(() => null);
  const password = String(body?.password ?? "");
  const pin = String(body?.pin ?? "");
  const c = await credentials();
  if (!c) return json({ error: "Admin isn't set up yet.", setup_needed: true }, 409);
  if (c.locked_until && Date.parse(c.locked_until) > Date.now()) {
    const mins = Math.ceil((Date.parse(c.locked_until) - Date.now()) / 60_000);
    return json({ error: `Too many tries. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` }, 429);
  }
  const [p, n] = await Promise.all([pbkdf2(password, c.password_salt, c.iterations), pbkdf2(pin, c.pin_salt, c.iterations)]);
  const ok = sameText(p, c.password_hash) && sameText(n, c.pin_hash);
  if (!ok) {
    const failed = c.failed_count + 1;
    const lock = failed >= MAX_TRIES;
    await patch("delicious_admin_credentials", "id=eq.1", {
      failed_count: lock ? 0 : failed,
      locked_until: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null,
    });
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: lock ? `Too many tries. Sign-in is locked for ${LOCK_MINUTES} minutes.` : "Wrong password or PIN." }, 401);
  }
  if (c.failed_count || c.locked_until) await patch("delicious_admin_credentials", "id=eq.1", { failed_count: 0, locked_until: null });
  return newSession();
}

async function isAdmin(req: Request): Promise<boolean> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token.length !== 64) return false;
  const rows: unknown[] = await rest(`delicious_admin_sessions?token_hash=eq.${await sha256(token)}&expires_at=gt.${new Date().toISOString()}&select=token_hash`);
  return rows.length > 0;
}

async function adminPosts(url: URL): Promise<Response> {
  const status = url.searchParams.get("status");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 60), 200);
  const offset = Math.max(Number(url.searchParams.get("offset") ?? 0), 0);
  let q = `delicious_posts?order=created_at.desc&limit=${limit}&offset=${offset}&select=id,status,source,caption,voice_line,image_path,video_path,audio_path,published,error,created_at,ready_at,video_attempts`;
  if (status && /^[a-z,]+$/.test(status)) q += `&status=in.(${status})`;
  const posts: PostRow[] = await rest(q);
  const stats = await statsFor(posts.map((p) => p.id));
  return json({
    posts: posts.map((p) => ({
      ...publicPost(p, stats.get(p.id)),
      status: p.status,
      source: p.source,
      published: p.published,
      error: p.error,
      voice_line: p.voice_line,
      audio_url: publicURL(p.audio_path),
      video_attempts: p.video_attempts,
      stats: stats.get(p.id) ?? null,
    })),
  });
}

async function adminUpload(req: Request): Promise<Response> {
  const form = await req.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  const created: string[] = [];
  const skipped: string[] = [];
  for (const f of files.slice(0, 50)) {
    const ext = f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : f.type === "image/jpeg" ? "jpg" : null;
    if (!ext || f.size > 20 * 1024 * 1024) {
      skipped.push(f.name);
      continue;
    }
    const path = `${crypto.randomUUID()}.${ext}`;
    await upload(UPLOAD_BUCKET, path, new Uint8Array(await f.arrayBuffer()), f.type);
    const [row] = await insert("delicious_posts", { source: "upload", upload_path: path });
    created.push(row.id);
  }
  return json({ created, skipped });
}

async function adminSettings(req: Request): Promise<Response> {
  if (req.method === "PUT") {
    const body = await req.json().catch(() => ({}));
    const allowed: Record<string, (v: unknown) => boolean> = {
      daily_cap: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 500,
      paused: (v) => typeof v === "boolean",
      voice_id: (v) => typeof v === "string" && /^[A-Za-z0-9]{10,40}$/.test(v),
      image_model: (v) => typeof v === "string" && v.length < 60,
      text_model: (v) => typeof v === "string" && v.length < 60,
      video_model: (v) => typeof v === "string" && v.length < 60,
      wallet_address: isSolanaAddress,
      paywall_enabled: (v) => typeof v === "boolean",
      sub_price_usdc: (v) => typeof v === "number" && v >= 0.1 && v <= 1000,
    };
    const rows = Object.entries(body ?? {})
      .filter(([k, v]) => allowed[k]?.(v))
      .map(([key, value]) => ({ key, value, updated_at: new Date().toISOString() }));
    if (rows.length) {
      await rest("delicious_settings?on_conflict=key", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(rows),
      });
    }
  }
  const { cron_secret: _hidden, ...visible } = await settings();
  return json(visible);
}

async function adminRoute(req: Request, url: URL, parts: string[]): Promise<Response> {
  const [, what, id] = parts; // ["admin", what, id?]
  if (what === "status" && req.method === "GET") return adminStatus();
  if (what === "setup" && req.method === "POST") return setup(req);
  if (what === "login" && req.method === "POST") return login(req);
  if (!(await isAdmin(req))) return json({ error: "Sign in again" }, 401);

  if (what === "overview") {
    const days = Math.min(Math.max(Number(url.searchParams.get("days") ?? 14), 1), 365);
    return json(await rpc("delicious_overview", { days }));
  }
  if (what === "posts" && !id && req.method === "GET") return adminPosts(url);
  if (what === "posts" && id && UUID.test(id)) {
    if (req.method === "PATCH") {
      const body = await req.json().catch(() => ({}));
      const values: Record<string, unknown> = {};
      if (typeof body.published === "boolean") values.published = body.published;
      if (body.retry === true) Object.assign(values, { status: "queued", attempts: 0, error: null });
      if (body.retry_video === true) Object.assign(values, { video_attempts: 0, error: null });
      const rows = await patch("delicious_posts", `id=eq.${id}`, values);
      return json({ updated: rows.length });
    }
    if (req.method === "DELETE") {
      const [p]: PostRow[] & { upload_path?: string }[] = await rest(`delicious_posts?id=eq.${id}&select=image_path,video_path,audio_path,upload_path`);
      await rest(`delicious_posts?id=eq.${id}`, { method: "DELETE" });
      if (p) {
        await removeObjects(MEDIA_BUCKET, [p.image_path, p.video_path, p.audio_path].filter(Boolean) as string[]);
        // deno-lint-ignore no-explicit-any
        const up = (p as any).upload_path;
        if (up) await removeObjects(UPLOAD_BUCKET, [up]);
      }
      return json({ deleted: true });
    }
  }
  if (what === "upload" && req.method === "POST") return adminUpload(req);
  if (what === "settings") return adminSettings(req);
  if (what === "generate" && req.method === "POST") return json(await tick());
  return json({ error: "Not found" }, 404);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("delicious-app");
  const route = i >= 0 ? parts.slice(i + 1) : parts;

  try {
    if (route[0] === "feed" && req.method === "GET") return await feed(url);
    if (route[0] === "posts" && req.method === "GET") return await postsByID(url);
    if (route[0] === "events" && req.method === "POST") return await events(req);
    if (route[0] === "audio" && req.method === "POST") return await audio(req);
    if (route[0] === "access" && req.method === "GET") {
      return json(await access((url.searchParams.get("device_id") ?? "").slice(0, 64), await settings()));
    }
    if (route[0] === "pay" && !route[1] && req.method === "POST") {
      const body = await req.json().catch(() => null);
      const device = String(body?.device_id ?? "").slice(0, 64);
      if (!device) return json({ error: "device_id required" }, 400);
      const res = await createPayment(device, await settings());
      return json(res, "error" in res ? 409 : 200);
    }
    if (route[0] === "pay" && route[1] && UUID.test(route[1]) && req.method === "GET") {
      const res = await checkPayment(route[1], (url.searchParams.get("device_id") ?? "").slice(0, 64), await settings());
      return res ? json(res) : json({ error: "Not found" }, 404);
    }
    if (route[0] === "tick" && req.method === "POST") {
      const auth = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      // The cron secret lives in delicious_settings (no client access), written by the pg_cron setup.
      const secret = String((await settings()).cron_secret ?? "");
      if (secret.length < 32 || auth.length !== secret.length || (await sha256(auth)) !== (await sha256(secret))) return json({ error: "Forbidden" }, 403);
      return json(await tick());
    }
    if (route[0] === "admin") return await adminRoute(req, url, route);
    return json({ error: "Not found" }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: String(e).slice(0, 300) }, 500);
  }
});
