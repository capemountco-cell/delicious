// Minimal PostgREST + Storage helpers using the service role (server only).
const BASE = Deno.env.get("SUPABASE_URL") ?? "";
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const AUTH = { apikey: KEY, Authorization: `Bearer ${KEY}` };

export const MEDIA_BUCKET = "delicious-media";
export const UPLOAD_BUCKET = "delicious-uploads";

// deno-lint-ignore no-explicit-any
export async function rest(path: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(`${BASE}/rest/v1/${path}`, {
    ...init,
    headers: { ...AUTH, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`db ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// deno-lint-ignore no-explicit-any
export function insert(table: string, row: unknown, extra = ""): Promise<any> {
  return rest(`${table}${extra}`, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(row) });
}

// deno-lint-ignore no-explicit-any
export function patch(table: string, filter: string, values: unknown): Promise<any[]> {
  return rest(`${table}?${filter}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ ...(values as object), updated_at: new Date().toISOString() }),
  });
}

// deno-lint-ignore no-explicit-any
export function rpc(fn: string, args: unknown): Promise<any> {
  return rest(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
}

export async function upload(bucket: string, path: string, body: Uint8Array | Blob, contentType: string): Promise<void> {
  const r = await fetch(`${BASE}/storage/v1/object/${bucket}/${path}`, {
    method: "POST",
    headers: { ...AUTH, "Content-Type": contentType, "x-upsert": "true", "Cache-Control": "max-age=31536000" },
    body,
  });
  if (!r.ok) throw new Error(`storage ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

export async function download(bucket: string, path: string): Promise<Uint8Array> {
  const r = await fetch(`${BASE}/storage/v1/object/${bucket}/${path}`, { headers: AUTH });
  if (!r.ok) throw new Error(`storage ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

export async function removeObjects(bucket: string, paths: string[]): Promise<void> {
  if (!paths.length) return;
  await fetch(`${BASE}/storage/v1/object/${bucket}`, {
    method: "DELETE",
    headers: { ...AUTH, "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: paths }),
  }).catch(() => {});
}

export function publicURL(path: string | null | undefined): string | null {
  return path ? `${BASE}/storage/v1/object/public/${MEDIA_BUCKET}/${path}` : null;
}

// deno-lint-ignore no-explicit-any
export async function settings(): Promise<Record<string, any>> {
  const rows: { key: string; value: unknown }[] = await rest("delicious_settings?select=key,value");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
