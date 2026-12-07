// Same rules as the iOS app's URLInput: find the link in pasted text and recognise it again later.

const TRAILING = new Set([".", ",", ";", ":", "!", "?", ")", "]", "}", ">", '"', "'", "”", "’"]);

function clean(token: string): string {
  let s = token.replace(/^[<("'“‘]+/, "");
  while (s.length && TRAILING.has(s[s.length - 1])) {
    if (s.endsWith(")") && s.includes("(")) break;
    s = s.slice(0, -1);
  }
  return s;
}

function validated(text: string): URL | null {
  try {
    const u = new URL(text);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const h = u.hostname;
    if (!h.includes(".") || h.startsWith(".") || h.endsWith(".")) return null;
    return u;
  } catch {
    return null;
  }
}

/** First link in `text`: a full URL anywhere, or a bare domain when the text is a single word. */
export function extractURL(text: string): URL | null {
  const tokens = text.trim().split(/\s+/).filter(Boolean).map(clean);
  if (!tokens.length) return null;
  const full = tokens.find((t) => /^https?:\/\//i.test(t));
  if (full) return validated(full);
  if (tokens.length !== 1) return null;
  const t = tokens[0];
  if (!t.includes(".") || t.startsWith(".") || (t.includes("@") && !t.includes("/"))) return null;
  return validated("https://" + t);
}

/** "www.reddit.com" → "reddit.com". */
export function displayHost(host: string): string {
  const h = host.toLowerCase();
  for (const p of ["www.", "m.", "mobile."]) if (h.startsWith(p)) return h.slice(p.length);
  return h;
}

/** Key that recognises the same link again: no www, no fragment, no trailing slash. */
export function canonicalKey(u: URL): string {
  let path = u.pathname;
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path === "/") path = "";
  return `https://${displayHost(u.hostname)}${u.port ? ":" + u.port : ""}${path}${u.search === "?" ? "" : u.search}`;
}

/** Formats milliseconds of watch time: "42s", "12m", "3.4h". */
export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = s / 60;
  if (m < 60) return `${Math.round(m)}m`;
  return `${(m / 60).toFixed(1)}h`;
}

/** 1234 → "1.2K". */
export function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}
