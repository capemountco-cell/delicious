// delicious-api: GET ?url=<link> → { title, source, videos: [{ url, title?, poster?, referer? }] }
// Fetches the link server-side, finds playable videos, and caches results for 6 hours in
// public.delicious_parse_cache (service role only). Holds no user data.
import {
  APP_UA, MOBILE_SAFARI, canonicalKey, displayHost, extractFromHTML, isBlockedHost, isDirect, isReddit,
  isVideoContentType, normalizeMedia, parseReddit, parseStreamable, parseTikTok, parseX, redditJSONURL,
  streamableAPI, tiktokAPI, vReddit, xAPI, type Feed, type Video,
} from "./parse.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CACHE_HOURS = 6;
const MAX_BYTES = 4 * 1024 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function fetchLimited(url: string, headers: Record<string, string>): Promise<{ res: Response; body: string; finalURL: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { headers, redirect: "follow", signal: ctrl.signal });
    const final = new URL(res.url || url);
    if (isBlockedHost(final.hostname)) throw new Error("blocked redirect");
    if (isVideoContentType(res.headers.get("content-type"))) {
      await res.body?.cancel();
      return { res, body: "", finalURL: final.toString() };
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      chunks.push(value);
      if (size >= MAX_BYTES) {
        await reader.cancel();
        break;
      }
    }
    const all = new Uint8Array(size);
    let off = 0;
    for (const c of chunks) {
      all.set(c.subarray(0, Math.min(c.byteLength, size - off)), off);
      off += c.byteLength;
    }
    return { res, body: new TextDecoder().decode(all), finalURL: final.toString() };
  } finally {
    clearTimeout(timer);
  }
}

async function getJSON(url: string): Promise<unknown | null> {
  try {
    const { res, body } = await fetchLimited(url, { "User-Agent": APP_UA, Accept: "application/json" });
    return res.ok ? JSON.parse(body) : null;
  } catch {
    return null;
  }
}

async function resolveLink(input: URL): Promise<Feed> {
  const source = input.toString();
  const url = normalizeMedia(input);

  if (isDirect(url)) return { title: url.pathname.split("/").pop() ?? "Video", source, videos: [{ url: url.toString() }] };
  const v = vReddit(url);
  if (v) return { title: "Reddit video", source, videos: [v] };

  if (isReddit(url)) {
    let target = url;
    if (/\/s\/[^/]+/.test(url.pathname)) {
      try {
        target = new URL((await fetchLimited(url.toString(), { "User-Agent": MOBILE_SAFARI })).finalURL);
      } catch { /* keep original */ }
    }
    const j = redditJSONURL(target);
    const data = j ? await getJSON(j.toString()) : null;
    if (data) {
      const r = parseReddit(data);
      if (r.videos.length) return { title: r.title ?? "Reddit", source, videos: r.videos };
    }
  }

  const xs = xAPI(url);
  if (xs) {
    const data = await getJSON(xs);
    const r = data ? parseX(data, source) : null;
    if (r?.videos.length) return { title: r.title ?? "Post on X", source, videos: r.videos };
  }

  const st = streamableAPI(url);
  if (st) {
    const data = await getJSON(st);
    const r = data ? parseStreamable(data, source) : null;
    if (r?.videos.length) return { title: r.title ?? "Streamable", source, videos: r.videos };
  }

  const tt = tiktokAPI(url);
  if (tt) {
    const data = await getJSON(tt);
    const r = data ? parseTikTok(data, url) : null;
    if (r?.videos.length) return { title: r.title ?? "TikTok", source, videos: r.videos };
  }

  const { res, body, finalURL } = await fetchLimited(url.toString(), {
    "User-Agent": MOBILE_SAFARI,
    Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  });
  if (isVideoContentType(res.headers.get("content-type"))) {
    return { title: url.pathname.split("/").pop() || "Video", source, videos: [{ url: finalURL }] };
  }
  if (!res.ok) return { title: displayHost(url.hostname), source, videos: [] };
  const page = extractFromHTML(body, new URL(finalURL));
  return { title: page.title ?? displayHost(url.hostname), source, videos: page.videos };
}

async function cacheGet(key: string): Promise<Feed | null> {
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
  const since = new Date(Date.now() - CACHE_HOURS * 3600_000).toISOString();
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/delicious_parse_cache?url_key=eq.${encodeURIComponent(key)}&updated_at=gte.${encodeURIComponent(since)}&select=source_url,title,videos,hits`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } },
  ).catch(() => null);
  if (!r?.ok) return null;
  const rows = await r.json().catch(() => []);
  const row = rows?.[0];
  if (!row) return null;
  // Count the hit; failures don't matter.
  fetch(`${SUPABASE_URL}/rest/v1/delicious_parse_cache?url_key=eq.${encodeURIComponent(key)}`, {
    method: "PATCH",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ hits: (row.hits ?? 0) + 1 }),
  }).catch(() => {});
  return { title: row.title ?? "", source: row.source_url, videos: row.videos as Video[] };
}

async function cachePut(key: string, feed: Feed): Promise<void> {
  if (!SUPABASE_URL || !SERVICE_KEY || !feed.videos.length) return;
  await fetch(`${SUPABASE_URL}/rest/v1/delicious_parse_cache?on_conflict=url_key`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({ url_key: key, source_url: feed.source, title: feed.title, videos: feed.videos, updated_at: new Date().toISOString() }),
  }).catch(() => {});
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "GET") return json({ error: "Use GET ?url=<link>" }, 405);

  const raw = new URL(req.url).searchParams.get("url")?.trim();
  if (!raw) return json({ error: "Missing url" }, 400);
  let input: URL;
  try {
    input = new URL(raw);
  } catch {
    return json({ error: "Not a URL" }, 400);
  }
  if ((input.protocol !== "http:" && input.protocol !== "https:") || isBlockedHost(input.hostname)) {
    return json({ error: "That address can't be fetched" }, 400);
  }

  const key = canonicalKey(input.toString());
  const fresh = new URL(req.url).searchParams.get("fresh") === "1";
  if (!fresh) {
    const cached = await cacheGet(key);
    if (cached) return json({ ...cached, cached: true });
  }

  try {
    const feed = await resolveLink(input);
    await cachePut(key, feed);
    return json({ ...feed, cached: false });
  } catch (e) {
    return json({ title: displayHost(input.hostname), source: input.toString(), videos: [], error: String(e) }, 200);
  }
});
