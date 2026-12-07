// Link → playable videos. Pure functions, no I/O, so they can be tested outside Deno.
// Mirrors ios/Packages/DeliciousKit (the app's on-device fallback parser).

export type Video = { url: string; title?: string; poster?: string; referer?: string };
export type Feed = { title: string; source: string; videos: Video[] };

export const MOBILE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
export const APP_UA = "server:com.capemount.delicious:v1.0 (by Delicious app)";

const PLAYABLE = new Set(["mp4", "m4v", "mov", "m3u8"]);
const UNPLAYABLE = new Set(["webm", "flv", "mkv", "avi", "wmv", "mpd", "ogv"]);
const MAX_VIDEOS = 300;

export function ext(u: URL): string {
  const last = u.pathname.split("/").pop() ?? "";
  const i = last.lastIndexOf(".");
  return i >= 0 ? last.slice(i + 1).toLowerCase() : "";
}
export const isDirect = (u: URL) => PLAYABLE.has(ext(u));
export const isUnplayable = (u: URL) => UNPLAYABLE.has(ext(u));
export function isVideoContentType(t: string | null | undefined): boolean {
  if (!t) return false;
  const s = t.toLowerCase();
  if (s.includes("webm") || s.includes("ogg")) return false;
  return s.startsWith("video/") || s.includes("mpegurl");
}

export function displayHost(h: string): string {
  const s = h.toLowerCase();
  for (const p of ["www.", "m.", "mobile."]) if (s.startsWith(p)) return s.slice(p.length);
  return s;
}

export function canonicalKey(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    u.protocol = "https:";
    u.hostname = displayHost(u.hostname);
    let p = u.pathname;
    while (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
    u.pathname = p;
    let s = u.toString();
    if (s.endsWith("/") && u.pathname === "/" && !u.search) s = s.slice(0, -1);
    return s;
  } catch {
    return raw;
  }
}

export function normalizeMedia(u: URL): URL {
  if (u.hostname.toLowerCase().endsWith("imgur.com") && ext(u) === "gifv") {
    const n = new URL(u.toString());
    n.hostname = "i.imgur.com";
    n.pathname = n.pathname.replace(/\.gifv$/i, ".mp4");
    return n;
  }
  return u;
}

/** Hosts the server refuses to fetch (internal networks, metadata endpoints). */
export function isBlockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (!h.includes(".") && !h.includes(":")) return true;
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (h.includes(":")) {
    if (h === "::1" || h === "::" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
  }
  return false;
}

// ---------- HTML ----------

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  const named: Record<string, string> = {
    "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " ",
  };
  let out = s.replace(/&(quot|apos|lt|gt|nbsp);/g, (m) => named[m]);
  out = out.replace(/&#(x?)([0-9a-fA-F]+);/g, (m, x, d) => {
    const code = parseInt(d, x ? 16 : 10);
    try {
      return String.fromCodePoint(code);
    } catch {
      return m;
    }
  });
  return out.replace(/&amp;/g, "&");
}

export function unescapeJS(s: string): string {
  if (!s.includes("\\")) return s;
  return s
    .replace(/\\\//g, "/")
    .replace(/\\u002[Ff]/g, "/")
    .replace(/\\u0026/g, "&")
    .replace(/\\u003[Dd]/g, "=");
}

function resolve(raw: string, base: URL): URL | null {
  let s = unescapeJS(decodeEntities(raw)).trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (lower.startsWith("blob:") || lower.startsWith("data:") || lower.startsWith("javascript:") || lower.startsWith("#")) return null;
  if (s.startsWith("//")) s = base.protocol + s;
  try {
    const u = new URL(s, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u;
  } catch {
    return null;
  }
}

function attributes(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  for (const m of text.matchAll(re)) {
    const k = m[1].toLowerCase();
    if (!(k in out)) out[k] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

export function extractFromHTML(html: string, pageURL: URL): { title?: string; poster?: string; videos: Video[] } {
  let base = pageURL;
  let title: string | undefined;
  let poster: URL | undefined;
  let ogType: string | undefined;
  const og: string[] = [];
  const tagged: [string, string | undefined][] = [];

  for (const m of html.matchAll(/<(meta|video|source|a|base)\b([^>]*)>/gi)) {
    const name = m[1].toLowerCase();
    const a = attributes(m[2]);
    if (name === "base") {
      const u = a.href ? resolve(a.href, pageURL) : null;
      if (u) base = u;
    } else if (name === "meta") {
      const key = (a.property ?? a.name ?? a.itemprop ?? "").toLowerCase();
      const content = a.content;
      if (!content) continue;
      if (key === "og:title" || key === "twitter:title") title ??= content;
      else if (["og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src", "thumbnailurl"].includes(key)) poster ??= resolve(content, base) ?? undefined;
      else if (["og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream", "contenturl"].includes(key)) og.push(content);
      else if (key === "og:video:type" || key === "twitter:player:stream:content_type") ogType = content.toLowerCase();
    } else if (name === "video") {
      const p = a.poster ?? a["data-poster"];
      for (const k of ["src", "data-src"]) if (a[k]) tagged.push([a[k], p]);
    } else if (name === "source") {
      // Only types AVPlayer plays (skips WebM, DASH manifests, …).
      if (a.type && !isVideoContentType(a.type)) continue;
      for (const k of ["src", "data-src"]) if (a[k]) tagged.push([a[k], undefined]);
    } else if (name === "a") {
      const u = a.href ? resolve(a.href, base) : null;
      if (u && isDirect(u)) tagged.push([a.href, undefined]);
    }
  }
  if (!title) {
    const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (t) title = t[1];
  }
  title = title ? decodeEntities(title).trim() || undefined : undefined;

  const seen = new Set<string>();
  const videos: Video[] = [];
  const add = (raw: string, p: string | undefined, trust: boolean) => {
    if (videos.length >= MAX_VIDEOS) return;
    const r = resolve(raw, base);
    if (!r) return;
    const u = normalizeMedia(r);
    if (isUnplayable(u)) return;
    if (!isDirect(u) && !trust) return;
    const k = new URL(u.toString());
    k.hash = "";
    k.protocol = "https:";
    if (seen.has(k.toString())) return;
    seen.add(k.toString());
    const v: Video = { url: u.toString(), referer: pageURL.toString() };
    if (title) v.title = title;
    const pu = p ? resolve(p, base) : null;
    if (pu) v.poster = pu.toString();
    videos.push(v);
  };
  const looksLikePage = (s: string) => /\.html|\.php|\/embed/i.test(s);
  const ogTrusted = isVideoContentType(ogType);
  for (const raw of og) add(raw, undefined, ogTrusted);
  for (const [raw, p] of tagged) add(raw, p, !looksLikePage(raw));
  const text = unescapeJS(decodeEntities(html));
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>\\]+?\.(?:mp4|m4v|mov|m3u8)\b(?:\?[^\s"'<>\\]*)?/gi)) add(m[0], undefined, false);

  if (videos.length === 1 && !videos[0].poster && poster) videos[0].poster = poster.toString();
  return { title, poster: poster?.toString(), videos };
}

// ---------- Reddit ----------

export function isReddit(u: URL): boolean {
  const h = u.hostname.toLowerCase();
  return h === "reddit.com" || h.endsWith(".reddit.com") || h === "redd.it" || h === "v.redd.it";
}

export function vReddit(u: URL): Video | null {
  if (u.hostname.toLowerCase() !== "v.redd.it") return null;
  const id = u.pathname.split("/").filter(Boolean)[0];
  return id ? { url: `https://v.redd.it/${id}/HLSPlaylist.m3u8`, referer: "https://www.reddit.com/" } : null;
}

export function redditJSONURL(u: URL): URL | null {
  const n = new URL(u.toString());
  let path = n.pathname;
  if (n.hostname.toLowerCase() === "redd.it") {
    const id = path.split("/").filter(Boolean)[0];
    if (!id) return null;
    path = `/comments/${id}`;
  }
  while (path.endsWith("/")) path = path.slice(0, -1);
  if (!path.endsWith(".json")) path += ".json";
  n.protocol = "https:";
  n.hostname = "www.reddit.com";
  n.pathname = path;
  n.hash = "";
  n.searchParams.delete("raw_json");
  n.searchParams.delete("limit");
  n.searchParams.set("raw_json", "1");
  n.searchParams.set("limit", "100");
  return n;
}

// deno-lint-ignore no-explicit-any
type J = any;

function jurl(s: unknown, base?: string): string | undefined {
  if (typeof s !== "string" || !s) return undefined;
  let v = decodeEntities(s);
  if (v.startsWith("//")) v = "https:" + v;
  try {
    const u = new URL(v, base);
    return u.protocol.startsWith("http") ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function parseReddit(root: J): { title?: string; videos: Video[] } {
  const posts: J[] = [];
  const collect = (n: J) => {
    if (Array.isArray(n)) return n.forEach(collect);
    if (n?.kind === "Listing") for (const c of n.data?.children ?? []) if (c?.kind === "t3" && c.data) posts.push(c.data);
  };
  collect(root);
  const seen = new Set<string>();
  const videos: Video[] = [];
  for (const post of posts) {
    const v = redditVideo(post);
    if (v && !seen.has(v.url)) {
      seen.add(v.url);
      videos.push(v);
    }
  }
  const title = posts.length === 1 ? posts[0].title : posts[0]?.subreddit_name_prefixed;
  return { title: title ? decodeEntities(title) : undefined, videos };
}

function redditVideo(post: J): Video | null {
  const title = post.title ? decodeEntities(post.title) : undefined;
  const referer = post.permalink ? `https://www.reddit.com${post.permalink}` : undefined;
  for (const p of [post, ...(post.crosspost_parent_list ?? [])]) {
    const poster = jurl(p.preview?.images?.[0]?.source?.url) ?? jurl(p.thumbnail);
    const rv = p.secure_media?.reddit_video ?? p.media?.reddit_video ?? p.preview?.reddit_video_preview;
    const url = jurl(rv?.hls_url ?? rv?.fallback_url);
    if (url) return clean({ url, title, poster, referer });
    const dest = jurl(p.url_overridden_by_dest ?? p.url);
    if (dest) {
      const n = normalizeMedia(new URL(dest));
      if (isDirect(n)) return clean({ url: n.toString(), title, poster, referer });
      const d = vReddit(new URL(dest));
      if (d) return clean({ url: d.url, title, poster, referer });
    }
  }
  return null;
}

function clean(v: Video): Video {
  const out: Video = { url: v.url };
  if (v.title) out.title = v.title;
  if (v.poster) out.poster = v.poster;
  if (v.referer) out.referer = v.referer;
  return out;
}

// ---------- X, Streamable, TikTok ----------

const X_HOSTS = new Set(["x.com", "twitter.com", "mobile.twitter.com", "mobile.x.com", "fxtwitter.com", "vxtwitter.com", "fixupx.com", "fixvx.com"]);

export function xAPI(u: URL): string | null {
  const h = u.hostname.toLowerCase();
  if (!X_HOSTS.has(h) && !X_HOSTS.has(displayHost(h))) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("status");
  const id = i >= 0 ? parts[i + 1] : undefined;
  return id && /^\d+$/.test(id) ? `https://api.fxtwitter.com/status/${id}` : null;
}

export function parseX(root: J, source: string): { title?: string; videos: Video[] } {
  const t = root?.tweet;
  const items: J[] = t?.media?.videos ?? t?.media?.all ?? [];
  const title = [t?.author?.name, t?.text].filter(Boolean).join(": ") || undefined;
  const videos = items
    .filter((m) => (m.type ?? "video") === "video" || m.type === "gif")
    .map((m) => ({ url: jurl(m.url), poster: jurl(m.thumbnail_url) }))
    .filter((m): m is { url: string; poster: string | undefined } => !!m.url)
    .map((m) => clean({ url: m.url, poster: m.poster, title, referer: source }));
  return { title, videos };
}

export function streamableAPI(u: URL): string | null {
  if (displayHost(u.hostname) !== "streamable.com") return null;
  const id = u.pathname.split("/").filter((p) => p && p !== "e" && p !== "o")[0];
  return id ? `https://api.streamable.com/videos/${id}` : null;
}

export function parseStreamable(root: J, source: string): { title?: string; videos: Video[] } {
  const f = root?.files?.mp4 ?? root?.files?.["mp4-mobile"];
  const url = jurl(f?.url);
  const title = root?.title || undefined;
  return { title, videos: url ? [clean({ url, title, poster: jurl(root?.thumbnail_url), referer: source })] : [] };
}

export function isTikTok(u: URL): boolean {
  const h = u.hostname.toLowerCase();
  return h === "tiktok.com" || h.endsWith(".tiktok.com");
}

export function tiktokProfile(u: URL): string | null {
  if (!isTikTok(u) || u.pathname.includes("/video/") || u.pathname.includes("/photo/")) return null;
  const first = u.pathname.split("/").filter(Boolean)[0];
  return first?.startsWith("@") && first.length > 1 ? first.slice(1) : null;
}

export function tiktokAPI(u: URL): string | null {
  if (!isTikTok(u)) return null;
  const name = tiktokProfile(u);
  if (name) return `https://www.tikwm.com/api/user/posts?unique_id=${encodeURIComponent(name)}&count=35`;
  return `https://www.tikwm.com/api/?url=${encodeURIComponent(u.toString())}&hd=1`;
}

export function parseTikTok(root: J, source: URL): { title?: string; videos: Video[] } {
  const d = root?.data;
  const items: J[] = d?.videos ?? (d ? [d] : []);
  const videos: Video[] = [];
  for (const it of items) {
    const url = jurl(it?.hdplay ?? it?.play, "https://www.tikwm.com");
    if (url) videos.push(clean({ url, title: it.title || undefined, poster: jurl(it.cover, "https://www.tikwm.com"), referer: source.toString() }));
  }
  const name = tiktokProfile(source);
  return { title: name ? `@${name}` : videos[0]?.title, videos };
}
