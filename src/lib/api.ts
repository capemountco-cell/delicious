import { APP_API } from "../config.ts";
import type { Traits } from "../../server/delicious-app/recommend.ts";
import { EventQueue, type EngagementEvent } from "./queue.ts";
import { adminToken, deviceId, setAdminToken } from "./store.ts";

export type Post = {
  id: string;
  kind: "video" | "image";
  video_url: string | null;
  image_url: string | null;
  caption: string | null;
  has_voice: boolean;
  likes: number;
  created_at: string;
  /** What she looks like and where (setting, outfit, hair…), for re-ranking on the phone. */
  traits?: Traits | null;
  /** The server's score for this viewer. */
  score?: number;
  /** This post's place in the feed: its id, or id#n when the feed has come round to it again. */
  key?: string;
  /** There is a video for this post (it may be held back behind the paywall). */
  has_video?: boolean;
};

/** The paywall: when on and not subscribed, posts show as stills with a play button that opens it. */
export type Access = { paywall: boolean; subscribed: boolean; expires_at: string | null; price: number; currency: "USDC" };

/** A Solana Pay request: USDC straight to the owner's wallet. `url` opens a wallet; it's also the QR code. */
export type Payment = {
  id: string;
  status: "pending" | "paid" | "expired";
  amount: number;
  currency: "USDC";
  network: "Solana";
  recipient: string;
  reference: string;
  url: string;
  expires_at: string;
  access?: Access;
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`${APP_API}${path}`, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error ?? `Request failed (${r.status})`), { status: r.status });
  return body as T;
}

/** Next posts ranked for this device. `have` is what's already loaded (newest last), so nothing repeats. */
export function loadFeed(have: string[]): Promise<{ posts: Post[]; next_before: string | null; access?: Access }> {
  const q = new URLSearchParams({ limit: "10", device_id: deviceId() });
  if (have.length) q.set("exclude", have.slice(-140).join(","));
  return call(`/feed?${q}`);
}

/** Posts by id, in the same order (the Saved tab shows your likes). */
export function postsByID(ids: string[]): Promise<{ posts: Post[] }> {
  if (!ids.length) return Promise.resolve({ posts: [] });
  return call(`/posts?ids=${ids.slice(0, 200).join(",")}&device_id=${encodeURIComponent(deviceId())}`);
}

export const startPayment = () =>
  call<Payment>("/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ device_id: deviceId() }) });

export const checkPayment = (id: string) => call<Payment>(`/pay/${id}?device_id=${encodeURIComponent(deviceId())}`);

export function voiceFor(postId: string): Promise<{ url: string; text: string }> {
  return call("/audio", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ post_id: postId, device_id: deviceId(), platform: "web" }),
  });
}

function sendEvents(batch: EngagementEvent[], beacon = false): void {
  const body = JSON.stringify({ device_id: deviceId(), platform: "web", events: batch });
  // text/plain keeps the beacon a simple request (no preflight); the server reads it as JSON either way.
  if (beacon && navigator.sendBeacon?.(`${APP_API}/events`, new Blob([body], { type: "text/plain" }))) return;
  fetch(`${APP_API}/events`, { method: "POST", headers: { "Content-Type": "text/plain" }, body, keepalive: true }).catch(() => {});
}

let leaving = false;
export const events = new EventQueue((b) => sendEvents(b, leaving));
setInterval(() => events.flush(), 10_000);
addEventListener("pagehide", () => {
  leaving = true;
  events.flush();
  leaving = false;
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    leaving = true;
    events.flush();
    leaving = false;
  }
});

// ---------- admin ----------

export type AdminPost = Post & {
  status: string;
  source: string;
  published: boolean;
  error: string | null;
  voice_line: string | null;
  audio_url: string | null;
  video_attempts: number;
  stats: { views: number; viewers: number; watch_ms: number; completes: number; likes: number; shares: number; audio_plays: number } | null;
};

export type Overview = {
  totals: { views: number; viewers: number; watch_ms: number; completes: number; likes: number; shares: number; audio: number };
  daily: { day: string; views: number; viewers: number; likes: number; watch_ms: number }[];
  platforms: Record<string, number>;
  pipeline: Record<string, number>;
  created_today: number;
};

export type AdminSettings = {
  daily_cap: number;
  paused: boolean;
  voice_id: string;
  image_model: string;
  text_model: string;
  video_model: string;
  /** Solana wallet that receives subscription payments (USDC). */
  wallet_address?: string;
  paywall_enabled?: boolean;
  sub_price_usdc?: number;
};

export class SignedOut extends Error {}

async function admin<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = adminToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  try {
    return await call<T>(`/admin${path}`, { ...init, headers });
  } catch (e) {
    if ((e as { status?: number }).status === 401) {
      setAdminToken(null);
      throw new SignedOut("Sign in again");
    }
    throw e;
  }
}

const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const adminAPI = {
  status: () => call<{ setup_needed: boolean }>("/admin/status"),
  async setup(password: string, pin: string) {
    const { token } = await call<{ token: string }>("/admin/setup", jsonInit("POST", { password, pin }));
    setAdminToken(token);
  },
  async login(password: string, pin: string) {
    const { token } = await call<{ token: string }>("/admin/login", jsonInit("POST", { password, pin }));
    setAdminToken(token);
  },
  overview: (days: number) => admin<Overview>(`/overview?days=${days}`),
  posts: (status?: string) => admin<{ posts: AdminPost[] }>(`/posts?limit=120${status ? `&status=${status}` : ""}`),
  update: (id: string, body: { published?: boolean; retry?: boolean; retry_video?: boolean }) => admin(`/posts/${id}`, jsonInit("PATCH", body)),
  remove: (id: string) => admin(`/posts/${id}`, { method: "DELETE" }),
  upload(files: File[]) {
    const form = new FormData();
    for (const f of files) form.append("files", f, f.name);
    return admin<{ created: string[]; skipped: string[] }>("/upload", { method: "POST", body: form });
  },
  settings: () => admin<AdminSettings>("/settings"),
  saveSettings: (s: Partial<AdminSettings>) => admin<AdminSettings>("/settings", jsonInit("PUT", s)),
  generate: () => admin<Record<string, unknown>>("/generate", { method: "POST" }),
};
