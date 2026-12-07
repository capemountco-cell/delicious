// The generation loop. Each tick (every 2 minutes from pg_cron, or on demand from admin):
//  1. finish video jobs that are done,
//  2. start videos for new images,
//  3. top up the queue with a new original recipe (within the daily cap),
//  4. turn one queued post into an image (uploads first).
// A post is visible in the feed as soon as its image exists; the video replaces it when ready.
import { chatJSON, generateImage, pollVideo, startVideo } from "./ai.ts";
import { learn, steeredRecipe } from "./recommend.ts";
import { download, insert, MEDIA_BUCKET, patch, publicURL, rest, settings, toBase64, upload, UPLOAD_BUCKET } from "./db.ts";
import { imagePrompt, motionPrompt, recipeFromUpload, recipeKey, UPLOAD_DESCRIBE_PROMPT, voiceLine, type Recipe } from "./recipe.ts";

type Post = {
  id: string;
  status: string;
  source: string;
  recipe: Recipe;
  recipe_key: string | null;
  upload_path: string | null;
  image_path: string | null;
  xai_request_id: string | null;
  motion_prompt: string | null;
  video_attempts: number;
  attempts: number;
  updated_at: string;
  error?: string | null;
};

const MAX_VIDEO_ATTEMPTS = 4;
/** Every post should become a video: when this many images are waiting for one, no new images are made (unless xAI is out of credits). */
export const MAX_WAITING_FOR_VIDEO = 3;
/** Out of xAI credits: a billing problem, not the post's fault, so it never uses up the post's tries. */
export const isBillingError = (e: unknown) => /credit|spending limit/i.test(String(e));

export async function tick(): Promise<Record<string, unknown>> {
  const log: Record<string, unknown> = {};
  const cfg = await settings();

  log.videosFinished = await finishVideos();
  if (cfg.paused === true) return { ...log, paused: true };
  log.videosStarted = await startVideos(String(cfg.video_model ?? "grok-imagine-video-1.5"));

  // Free posts stuck in "imaging" (a run that died mid-way).
  const stale = new Date(Date.now() - 6 * 60_000).toISOString();
  await patch("delicious_posts", `status=eq.imaging&updated_at=lt.${stale}`, { status: "queued" });

  log.queued = await topUp(Number(cfg.daily_cap ?? 20));
  log.imaged = await makeOneImage(String(cfg.image_model ?? "gpt-image-2"), String(cfg.text_model ?? "gpt-5-mini"));
  return log;
}

async function topUp(dailyCap: number): Promise<string | null> {
  const queued: Post[] = await rest("delicious_posts?status=in.(queued,imaging)&select=id&limit=1");
  if (queued.length) return null;
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const today: { id: string }[] = await rest(`delicious_posts?created_at=gte.${since.toISOString()}&select=id`);
  if (today.length >= dailyCap) return null;
  // Normally new images wait for videos to catch up. While xAI is out of credits, images keep coming
  // as stills (the feed must never run dry); they animate once credits are back.
  const waiting: { id: string }[] = await rest(`delicious_posts?status=eq.imaged&video_attempts=lt.${MAX_VIDEO_ATTEMPTS}&select=id&limit=${MAX_WAITING_FOR_VIDEO}`);
  const outOfCredits: { id: string }[] = await rest("delicious_posts?status=eq.imaged&error=ilike.*credits*&select=id&limit=1");
  if (waiting.length >= MAX_WAITING_FOR_VIDEO && !outOfCredits.length) return null;
  // Everyone's engagement steers what gets made next: new recipes lean toward traits people liked,
  // watched through or asked to hear in the last two weeks (and away from quick skips).
  const twoWeeks = new Date(Date.now() - 14 * 86_400_000).toISOString();
  type Row = { type: string; value_ms: number | null; duration_ms: number | null; created_at: string; delicious_posts: { recipe: Recipe } | null };
  const recent: Row[] = await rest(
    `delicious_events?type=in.(like,unlike,share,complete,audio,not_interested,watch)&created_at=gte.${twoWeeks}&order=created_at.desc&limit=4000&select=type,value_ms,duration_ms,created_at,delicious_posts(recipe)`,
  ).catch(() => []);
  const taste = learn(recent.map((e) => ({ type: e.type, value_ms: e.value_ms, duration_ms: e.duration_ms, recipe: e.delicious_posts?.recipe, at: e.created_at })));
  for (let i = 0; i < 5; i++) {
    const recipe = steeredRecipe(taste);
    try {
      const [row] = await insert("delicious_posts", { source: "auto", recipe, recipe_key: recipeKey(recipe), motion_prompt: motionPrompt(recipe) });
      return row.id;
    } catch (e) {
      if (!String(e).includes("23505")) throw e; // only retry duplicate recipes
    }
  }
  return null;
}

async function makeOneImage(imageModel: string, textModel: string): Promise<string | null> {
  const candidates: Post[] = await rest(
    "delicious_posts?status=eq.queued&order=source.desc,created_at.asc&limit=1&select=*",
  ); // "upload" sorts after "auto" alphabetically, so desc puts uploads first
  const post = candidates[0];
  if (!post) return null;
  const claimed = await patch("delicious_posts", `id=eq.${post.id}&status=eq.queued`, { status: "imaging" });
  if (!claimed.length) return null; // another run took it

  try {
    let recipe = post.recipe;
    if (post.source === "upload" && post.upload_path && !recipe?.scene) {
      const bytes = await download(UPLOAD_BUCKET, post.upload_path);
      const mime = post.upload_path.endsWith(".png") ? "image/png" : post.upload_path.endsWith(".webp") ? "image/webp" : "image/jpeg";
      const desc = await chatJSON(textModel, UPLOAD_DESCRIBE_PROMPT, "Describe this photo.", `data:${mime};base64,${toBase64(bytes)}`);
      if (desc.possible_minor !== false) {
        await patch("delicious_posts", `id=eq.${post.id}`, { status: "failed", published: false, error: "Upload skipped: someone in it may be under 18, or age is unclear." });
        return null;
      }
      recipe = recipeFromUpload(desc);
    }

    const prompt = imagePrompt(recipe);
    // Only the image costs an OpenAI call; there is no caption, and the voice line comes from a local list.
    const png = await generateImage(imageModel, prompt);
    const path = `images/${post.id}.png`;
    await upload(MEDIA_BUCKET, path, png, "image/png");
    await patch("delicious_posts", `id=eq.${post.id}`, {
      status: "imaged",
      recipe,
      recipe_key: post.recipe_key ?? recipeKey(recipe),
      image_prompt: prompt,
      motion_prompt: post.motion_prompt ?? motionPrompt(recipe),
      caption: null,
      voice_line: voiceLine(),
      image_path: path,
      error: null,
      ready_at: new Date().toISOString(),
    });
    return post.id;
  } catch (e) {
    const attempts = post.attempts + 1;
    await patch("delicious_posts", `id=eq.${post.id}`, {
      status: attempts >= 3 ? "failed" : "queued",
      attempts,
      error: String(e).slice(0, 500),
    });
    return null;
  }
}

async function startVideos(model: string): Promise<number> {
  // Back off between attempts (credits, rate limits): 10 min × attempts.
  const posts: Post[] = await rest(
    `delicious_posts?status=eq.imaged&video_attempts=lt.${MAX_VIDEO_ATTEMPTS}&order=ready_at.desc&limit=4&select=id,image_path,motion_prompt,video_attempts,updated_at,recipe,error`,
  );
  // Out of credits recently: check again every 10 minutes, not every tick.
  if (posts.some((p) => isBillingError(p.error) && Date.now() - Date.parse(p.updated_at) < 10 * 60_000)) return 0;
  let started = 0;
  for (const p of posts) {
    if (started >= 2) break;
    const wait = p.video_attempts * 10 * 60_000;
    if (p.video_attempts > 0 && Date.now() - Date.parse(p.updated_at) < wait) continue;
    const img = publicURL(p.image_path);
    if (!img) continue;
    try {
      const id = await startVideo(model, img, p.motion_prompt ?? motionPrompt(p.recipe));
      await patch("delicious_posts", `id=eq.${p.id}&status=eq.imaged`, { status: "animating", xai_request_id: id, error: null });
      started++;
    } catch (e) {
      // A billing error keeps the post's tries (it animates as soon as credits are back); other errors use one.
      const billing = isBillingError(e);
      await patch("delicious_posts", `id=eq.${p.id}`, { video_attempts: p.video_attempts + (billing ? 0 : 1), error: String(e).slice(0, 500) });
      if (billing || /permission/i.test(String(e))) break; // no point trying the rest this tick
    }
  }
  return started;
}

async function finishVideos(): Promise<number> {
  const posts: Post[] = await rest("delicious_posts?status=eq.animating&order=updated_at.asc&limit=6&select=id,xai_request_id,video_attempts,updated_at");
  let done = 0;
  for (const p of posts) {
    if (!p.xai_request_id) continue;
    const res = await pollVideo(p.xai_request_id);
    if (res.state === "done") {
      try {
        const mp4 = new Uint8Array(await (await fetch(res.url)).arrayBuffer());
        const path = `videos/${p.id}.mp4`;
        await upload(MEDIA_BUCKET, path, mp4, "video/mp4");
        await patch("delicious_posts", `id=eq.${p.id}`, { status: "ready", video_path: path, error: null });
        done++;
      } catch (e) {
        await patch("delicious_posts", `id=eq.${p.id}`, { status: "imaged", video_attempts: p.video_attempts + 1, error: String(e).slice(0, 500) });
      }
    } else if (res.state === "failed") {
      await patch("delicious_posts", `id=eq.${p.id}`, { status: "imaged", video_attempts: p.video_attempts + 1, error: res.error.slice(0, 500) });
    } else if (Date.now() - Date.parse(p.updated_at) > 30 * 60_000) {
      await patch("delicious_posts", `id=eq.${p.id}`, { status: "imaged", video_attempts: p.video_attempts + 1, error: "video timed out" });
    }
  }
  return done;
}
