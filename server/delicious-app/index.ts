// delicious-app: the Delicious feed backend.
//   GET  /feed?limit=&before=      ready posts, newest first (images until their video is ready)
//   POST /events                   engagement events from the apps
//   POST /audio                    voice line for a post (generated on first request, then cached)
//   POST /tick                     one generation step (pg_cron, bearer = settings.cron_secret)
//   /admin/*                       admin API (password login → bearer token)
import { speak } from "./ai.ts";
import { insert, MEDIA_BUCKET, patch, publicURL, removeObjects, rest, rpc, settings, sha256, upload, UPLOAD_BUCKET } from "./db.ts";
import { tick } from "./generate.ts";

const ADMIN_PASSWORD = Deno.env.get("DELICIOUS_ADMIN_PASSWORD") ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_TYPES = new Set(["view", "watch", "complete", "like", "unlike", "share"]);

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

function publicPost(p: PostRow, s?: Stats) {
  return {
    id: p.id,
    kind: p.video_path ? "video" : "image",
    video_url: publicURL(p.video_path),
    image_url: publicURL(p.image_path),
    caption: p.caption,
    has_voice: !!p.voice_line,
    likes: Math.max(0, Number(s?.likes ?? 0)),
    created_at: p.ready_at ?? p.created_at,
  };
}

// ---------- public ----------

async function feed(url: URL): Promise<Response> {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 12), 1), 30);
  const before = url.searchParams.get("before");
  let q = `delicious_posts?published=eq.true&status=in.(imaged,animating,ready)&image_path=not.is.null&order=ready_at.desc&limit=${limit}`;
  q += "&select=id,status,source,caption,voice_line,image_path,video_path,audio_path,published,error,created_at,ready_at,video_attempts";
  if (before && !Number.isNaN(Date.parse(before))) q += `&ready_at=lt.${encodeURIComponent(before)}`;
  const posts: PostRow[] = await rest(q);
  const stats = await statsFor(posts.map((p) => p.id));
  const items = posts.map((p) => publicPost(p, stats.get(p.id)));
  return json({ posts: items, next_before: posts.length === limit ? posts[posts.length - 1].ready_at : null });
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

async function login(req: Request): Promise<Response> {
  const body = await req.json().catch(() => null);
  const given = String(body?.password ?? "");
  const ok = ADMIN_PASSWORD.length >= 8 && given.length === ADMIN_PASSWORD.length &&
    (await sha256(given)) === (await sha256(ADMIN_PASSWORD));
  if (!ok) {
    await new Promise((r) => setTimeout(r, 800));
    return json({ error: "Wrong password" }, 401);
  }
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await insert("delicious_admin_sessions", { token_hash: await sha256(token), expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString() });
  return json({ token });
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
    if (route[0] === "events" && req.method === "POST") return await events(req);
    if (route[0] === "audio" && req.method === "POST") return await audio(req);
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
