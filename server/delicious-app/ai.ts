// Calls to OpenAI (images, text, vision), xAI (video) and ElevenLabs (voice). Keys stay on the server.
import { fromBase64 } from "./db.ts";

// This app has its own OpenAI key (the "Funimation" secret); the project-wide key is only a fallback until it is set.
const OPENAI = Deno.env.get("Funimation") || Deno.env.get("OPENAI_API_KEY") || "";
const XAI = Deno.env.get("XAI_API_KEY") ?? "";
const ELEVEN = Deno.env.get("ELEVENLABS_API_KEY") ?? "";

async function call(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function errorText(r: Response): Promise<string> {
  const t = await r.text();
  try {
    const j = JSON.parse(t);
    return `${r.status} ${j.error?.message ?? j.error ?? j.detail?.message ?? t}`.slice(0, 400);
  } catch {
    return `${r.status} ${t}`.slice(0, 400);
  }
}

/** Generates one vertical image; returns PNG bytes. */
export async function generateImage(model: string, prompt: string): Promise<Uint8Array> {
  const r = await call("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${OPENAI}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt, size: "1024x1536", quality: "high", moderation: "low", n: 1 }),
  }, 140_000);
  if (!r.ok) throw new Error(`image ${await errorText(r)}`);
  const j = await r.json();
  const b64 = j.data?.[0]?.b64_json;
  if (b64) return fromBase64(b64);
  const url = j.data?.[0]?.url;
  if (url) return new Uint8Array(await (await fetch(url)).arrayBuffer());
  throw new Error("image: empty response");
}

/** JSON-mode chat completion. `imageDataURL` adds an image for vision. */
// deno-lint-ignore no-explicit-any
export async function chatJSON(model: string, system: string, user: string, imageDataURL?: string): Promise<any> {
  const content = imageDataURL
    ? [{ type: "text", text: user }, { type: "image_url", image_url: { url: imageDataURL } }]
    : user;
  const r = await call("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${OPENAI}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content }],
    }),
  }, 60_000);
  if (!r.ok) throw new Error(`text ${await errorText(r)}`);
  const j = await r.json();
  return JSON.parse(j.choices?.[0]?.message?.content ?? "{}");
}

/** Starts an image-to-video job; returns xAI's request id. */
export async function startVideo(model: string, imageURL: string, prompt: string): Promise<string> {
  const r = await call("https://api.x.ai/v1/videos/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${XAI}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt, image: { url: imageURL }, duration: 6, aspect_ratio: "2:3", resolution: "720p" }),
  }, 30_000);
  if (!r.ok) throw new Error(`video ${await errorText(r)}`);
  const j = await r.json();
  if (!j.request_id) throw new Error("video: no request id");
  return j.request_id;
}

export type VideoPoll = { state: "pending" } | { state: "done"; url: string } | { state: "failed"; error: string };

export async function pollVideo(requestId: string): Promise<VideoPoll> {
  const r = await call(`https://api.x.ai/v1/videos/${requestId}`, { headers: { Authorization: `Bearer ${XAI}` } }, 20_000);
  if (!r.ok) {
    if (r.status >= 500) return { state: "pending" };
    return { state: "failed", error: `poll ${await errorText(r)}` };
  }
  const j = await r.json();
  if (j.status === "done") {
    if (j.video?.respect_moderation === false || !j.video?.url) return { state: "failed", error: "video blocked by moderation" };
    return { state: "done", url: j.video.url };
  }
  if (j.status === "failed" || j.error) return { state: "failed", error: j.error?.message ?? "video failed" };
  return { state: "pending" };
}

/** Speaks `text` with the given ElevenLabs voice; returns MP3 bytes. */
export async function speak(voiceId: string, text: string): Promise<Uint8Array> {
  const r = await call(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": ELEVEN, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
      voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.45, use_speaker_boost: true },
    }),
  }, 60_000);
  if (!r.ok) throw new Error(`voice ${await errorText(r)}`);
  return new Uint8Array(await r.arrayBuffer());
}
