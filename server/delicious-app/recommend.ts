// The Delicious recommendation engine, modelled on how TikTok describes its For You feed:
//  * every interaction feeds a prediction score per post (likes, shares, pressing to hear her voice,
//    rewatching, and above all passive watch time: leaving within 3 seconds says "not for me");
//  * recent behaviour counts most, so taste follows the viewer in real time;
//  * consecutive posts are kept different from each other, already-seen posts don't come back,
//    and a share of slots explores new styles so the feed doesn't narrow into one look;
//  * "Not interested" is a strong negative; new viewers start from what's popular.
// From X's open-sourced For You ranking (github.com/twitter/the-algorithm, xai-org/x-algorithm):
//  * "people who liked this also liked that": posts are related by who engaged with them, which
//    catches taste the traits miss (the SimClusters / UTEG idea, without a follow graph);
//  * feedback fatigue: "not interested" holds back look-alike posts strongly at first, and the
//    hold fades over two weeks instead of lasting forever;
//  * shares are the strongest positive; repeats of one scene in a page decay to a floor
//    (X's author-diversity rule, applied to scenes).
// The same file runs on the server (ranking pages, steering generation) and in the web app
// (re-ranking the next few posts instantly after each swipe). Pure functions, unit-tested with Node.
import { CAMERAS, EXPRESSIONS, EXTRAS, EYES, FIGURES, HAIR, LIGHTING, newRecipe, POSES, SCENES, SKIN, type Rand, type Recipe } from "./recipe.ts";

export const TRAITS = ["scene", "outfit", "hair", "skin", "eyes", "figure", "pose", "expression", "camera", "lighting", "extra"] as const;
export type Trait = (typeof TRAITS)[number];
export type Traits = Partial<Record<Trait, string>>;

/** How much each trait counts when matching a post to someone's taste. */
export const TRAIT_WEIGHT: Record<Trait, number> = {
  scene: 1.2, outfit: 1.2, hair: 1, figure: 1, skin: 0.8, pose: 0.7, expression: 0.6, eyes: 0.5, lighting: 0.5, camera: 0.4, extra: 0.3,
};

/** Leaving a post sooner than this counts against it. */
export const QUICK_SKIP_MS = 3000;
/** Videos are about 6 s; stills count as fully watched after 6 s. */
export const DEFAULT_DURATION_MS = 6000;

export type Signal = {
  type: string;
  value_ms?: number | null;
  duration_ms?: number | null;
  recipe?: Traits | null;
  /** ISO time of the event; recent events count more. */
  at?: string | null;
};
export type Affinity = Map<string, number>;

/**
 * What one interaction says about the post. Passive watching matters as much as taps:
 * under 3 s is a clear "no", watching to the end is a "yes", and each loop (complete) adds more.
 */
export function signalWeight(type: string, valueMs?: number | null, durationMs?: number | null): number {
  switch (type) {
    case "like": return 3;
    case "unlike": return -3;
    case "share": return 4; // the strongest positive on X too
    case "audio": return 2; // pressed to hear her voice
    case "complete": return 1; // watched through (each loop counts)
    case "not_interested": return -6;
    case "watch": {
      const ms = Math.max(0, valueMs ?? 0);
      const dur = durationMs && durationMs > 0 ? durationMs : DEFAULT_DURATION_MS;
      if (ms < Math.min(QUICK_SKIP_MS, dur * 0.8)) return -1.2;
      return -0.2 + 1.7 * Math.min(ms / dur, 1); // 3 of 6 s ≈ +0.65, the whole video = +1.5
    }
    default: return 0;
  }
}

/** Recent behaviour counts most: double for this session (30 min), then halving every 3 days. */
export function recencyWeight(at: string | null | undefined, now = Date.now()): number {
  if (!at) return 1;
  const ageMs = Math.max(0, now - Date.parse(at));
  if (!Number.isFinite(ageMs)) return 1;
  return (ageMs < 30 * 60_000 ? 2 : 1) * Math.pow(0.5, ageMs / (3 * 86_400_000));
}

const traitKey = (t: string, v: unknown) => `${t}:${v}`;

/** Adds one signal to a taste profile (a score per trait value). */
export function addSignal(aff: Affinity, s: Signal, now = Date.now()): Affinity {
  const w = signalWeight(s.type, s.value_ms, s.duration_ms) * recencyWeight(s.at, now);
  if (!w || !s.recipe) return aff;
  for (const t of TRAITS) {
    const v = s.recipe[t];
    if (typeof v === "string" && v) aff.set(traitKey(t, v), (aff.get(traitKey(t, v)) ?? 0) + w);
  }
  return aff;
}

/** Builds a taste profile from a history of signals. */
export function learn(signals: Signal[], now = Date.now()): Affinity {
  const aff: Affinity = new Map();
  for (const s of signals) addSignal(aff, s, now);
  return aff;
}

/** A stable number in [0, 1) for a string, so exploration doesn't reshuffle between pages. */
export function unit(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h / 2 ** 32;
}

/** How well a post's traits match a taste, roughly -8..8. */
export function match(recipe: Traits | null | undefined, aff: Affinity): number {
  if (!recipe) return 0;
  let s = 0;
  for (const t of TRAITS) {
    const v = recipe[t];
    if (typeof v === "string") s += TRAIT_WEIGHT[t] * Math.tanh((aff.get(traitKey(t, v)) ?? 0) / 3);
  }
  return s;
}

/** How many traits of a post the viewer has no opinion on yet (for exploration). */
export function novelty(recipe: Traits | null | undefined, aff: Affinity): number {
  if (!recipe) return 0;
  let n = 0;
  for (const t of TRAITS) {
    const v = recipe[t];
    if (typeof v === "string" && Math.abs(aff.get(traitKey(t, v)) ?? 0) < 0.5) n += TRAIT_WEIGHT[t];
  }
  return n;
}

/** How alike two posts look (0..1), for keeping consecutive posts different. */
export function similarity(a: Traits | null | undefined, b: Traits | null | undefined): number {
  if (!a || !b) return 0;
  let same = 0;
  let total = 0;
  for (const t of ["scene", "outfit", "hair", "skin", "figure", "pose"] as const) {
    total += TRAIT_WEIGHT[t];
    if (a[t] && a[t] === b[t]) same += TRAIT_WEIGHT[t];
  }
  return same / total;
}

/** Engagement from everyone, as a 0..~1 quality score (new viewers start from what's popular). */
export type Popularity = { views: number; likes: number; completes: number; shares: number; audio_plays: number; quick_skips?: number; not_interested?: number };
export function quality(s: Popularity | undefined): number {
  if (!s) return 0;
  const good = 3 * Math.max(0, s.likes) + 4 * s.shares + 2 * s.audio_plays + s.completes;
  const bad = 1.2 * (s.quick_skips ?? 0) + 6 * (s.not_interested ?? 0);
  return Math.max(-1, Math.min(1.5, (good - bad) / (Number(s.views) + 6)));
}

/** One device's net positive engagement with one post (likes, shares, voice plays, loops). */
export type Engagement = { device_id: string; post_id: string; weight: number };

/**
 * "People who liked this also liked that": for each post the viewer engaged with, how close every
 * other post is, by cosine similarity over who engaged with both. Returns a score per post id,
 * summed over the viewer's own positives (weighted by how strongly they engaged).
 */
export function coEngagement(all: Engagement[], mine: Map<string, number>): Map<string, number> {
  const byPost = new Map<string, Map<string, number>>();
  for (const e of all) {
    if (!(e.weight > 0)) continue;
    let v = byPost.get(e.post_id);
    if (!v) byPost.set(e.post_id, (v = new Map()));
    v.set(e.device_id, (v.get(e.device_id) ?? 0) + Math.min(e.weight, 10));
  }
  const norm = new Map<string, number>();
  for (const [id, v] of byPost) norm.set(id, Math.sqrt([...v.values()].reduce((a, x) => a + x * x, 0)));
  const out = new Map<string, number>();
  for (const [liked, strength] of mine) {
    const a = byPost.get(liked);
    if (!a || !(strength > 0)) continue;
    for (const [id, b] of byPost) {
      if (id === liked) continue;
      let dot = 0;
      for (const [device, x] of a) dot += x * (b.get(device) ?? 0);
      if (dot > 0) out.set(id, (out.get(id) ?? 0) + Math.min(strength, 10) * (dot / (norm.get(liked)! * norm.get(id)!)));
    }
  }
  return out;
}

/** A "not interested" from the viewer, to hold back posts that look like it for a while. */
export type Dismissal = { recipe: Traits | null; at: string };
export const FATIGUE_DAYS = 14;

/** How much look-alikes of dismissed posts are held back: strongest at first, gone after two weeks. */
export function fatigue(recipe: Traits | null | undefined, dismissed: Dismissal[], now = Date.now()): number {
  let worst = 0;
  for (const d of dismissed) {
    const left = 1 - Math.max(0, now - Date.parse(d.at)) / (FATIGUE_DAYS * 86_400_000);
    if (left > 0) worst = Math.max(worst, left * similarity(recipe, d.recipe));
  }
  return worst;
}

/** Score cut for the nth post of a scene already in the page: 0, then decaying toward a floor (as X does per author). */
export function repeatPenalty(n: number): number {
  return 1.5 * (1 - (0.75 * Math.pow(0.5, n) + 0.25));
}

/** Posts at least this alike (0..1) count as look-alikes for the "never three in a row" rule. */
export const THIRD_ALIKE = 0.6;

/**
 * How far a seen post drops: always below anything new (12), further the more recently it was on
 * screen (up to +8 just now, fading over a day) and the more times it has been seen (+1.2 a view),
 * so repeats rotate through everything instead of replaying the favourites.
 */
export function seenPenalty(seenAtMs: number | undefined, now = Date.now(), views = 1): number {
  const timesSeen = 1.2 * Math.min(Math.max(views - 1, 0), 10);
  if (seenAtMs === undefined) return 12 + timesSeen;
  const hours = Math.max(0, now - seenAtMs) / 3_600_000;
  return 12 + 8 * Math.exp(-hours / 6) + timesSeen;
}

export type Candidate = { id: string; recipe: Traits | null; at: string };
export type Ranked<T> = T & { score: number };

/**
 * Orders posts for one viewer (TikTok-style): a prediction score from taste match, popularity and
 * freshness; already-seen posts go last; then a pass that keeps each post different from the two
 * before it, with every fifth slot given to something new to explore.
 */
export function rank<T extends Candidate>(
  posts: T[],
  aff: Affinity,
  seen: Set<string>,
  seed: string,
  opts: {
    now?: number;
    popularity?: Map<string, Popularity>;
    recent?: Traits[];
    co?: Map<string, number>;
    dismissed?: Dismissal[];
    /** When each seen post was last on screen (ms): the longer ago, the sooner it comes back. */
    seenAt?: Map<string, number>;
    /** How many times each seen post has been on screen. */
    seenCount?: Map<string, number>;
    /** Fresh randomness per request, so already-seen posts come back in a new mix on every open. */
    jitter?: () => number;
  } = {},
): Ranked<T>[] {
  const now = opts.now ?? Date.now();
  const pool = posts.map((p) => {
    const ageHours = Math.max(0, (now - Date.parse(p.at)) / 3_600_000) || 0;
    const base =
      match(p.recipe, aff) +
      1.2 * quality(opts.popularity?.get(p.id)) +
      1.2 * Math.exp(-ageHours / 48) +
      2 * Math.tanh((opts.co?.get(p.id) ?? 0) / 2) -
      5 * fatigue(p.recipe, opts.dismissed ?? [], now) +
      0.6 * unit(seed + p.id);
    // A repeat is ordered mostly by how long ago and how often it was seen, plus fresh randomness:
    // taste only nudges it, so a favourite doesn't open the feed every time.
    const score = seen.has(p.id)
      ? 0.25 * base - seenPenalty(opts.seenAt?.get(p.id), now, opts.seenCount?.get(p.id)) + 4 * (opts.jitter?.() ?? 0)
      : base;
    return { ...p, score };
  });
  return diversify(pool, aff, opts.recent ?? [], seed);
}

/**
 * Greedy pick: best score, minus likeness to the last two picks and a growing cut for each repeat
 * of a scene already in the page; every fifth slot explores.
 */
export function diversify<T extends Candidate & { score: number }>(pool: T[], aff: Affinity, recent: Traits[], seed: string, offset = 0): T[] {
  const left = [...pool];
  const out: T[] = [];
  const last: (Traits | null)[] = [...recent.slice(-2)];
  const scenes = new Map<string, number>();
  while (left.length) {
    // Exploration slots are fixed positions in the feed (5th, 10th…), so re-ranking never pushes them away.
    // Only while there is something unseen to explore: among repeats it would pick the same post every time.
    const explore = (offset + out.length) % 5 === 4 && aff.size > 0 && left.some((p) => p.score >= -6);
    let best = 0;
    let bestValue = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const p = left[i];
      const sims = last.map((r) => similarity(p.recipe, r));
      const alike = Math.max(0, ...sims);
      // Never three look-alikes in a row, however strong the taste for them (unless nothing else is left).
      const third = sims.length === 2 && Math.min(...sims) >= THIRD_ALIKE ? 20 : 0;
      const value = explore
        ? novelty(p.recipe, aff) + unit(seed + "x" + p.id) + (p.score < -6 ? -20 : 0) - third
        : p.score - 2.5 * alike - repeatPenalty(scenes.get(p.recipe?.scene ?? "") ?? 0) - third;
      if (value > bestValue) {
        bestValue = value;
        best = i;
      }
    }
    const [pick] = left.splice(best, 1);
    out.push(pick);
    if (pick.recipe?.scene) scenes.set(pick.recipe.scene, (scenes.get(pick.recipe.scene) ?? 0) + 1);
    last.push(pick.recipe);
    if (last.length > 2) last.shift();
  }
  return out;
}

/**
 * In the app, right after each swipe, like, voice press or "not interested": re-orders the posts
 * not yet on screen using this session's signals on top of the server's score. Instant, no network.
 * `offset` is the feed position of the first upcoming post.
 */
export function rerankUpcoming<T extends Candidate & { score?: number }>(upcoming: T[], session: Affinity, recent: Traits[], seed: string, offset = 0): T[] {
  // By position, not id: the same post can be in the queue twice once the feed comes round again.
  const pool = upcoming.map((p, i) => ({ ...p, score: (p.score ?? 0) + 1.5 * match(p.recipe, session), slot: i }));
  return diversify(pool, session, recent, seed, offset).map((p) => upcoming[p.slot]);
}

/** A post seen within this many swipes isn't shown again yet. */
export const REPEAT_GAP = 8;

/**
 * The feed never ends: new posts are added, and once everything has been seen the server sends
 * earlier ones again (best taste match first). A repeat is skipped if it was shown within the last
 * REPEAT_GAP posts, and gets its own `key` (id#n) so the app can show it as a separate page.
 */
export function extendFeed<T extends { id: string; key?: string }>(list: T[], page: T[], gap = REPEAT_GAP): T[] {
  const out = [...list];
  for (const p of page) {
    let last = -1;
    let count = 0;
    for (let i = 0; i < out.length; i++) {
      if (out[i].id === p.id) {
        last = i;
        count++;
      }
    }
    if (last >= 0 && last >= out.length - gap) continue;
    out.push({ ...p, key: count ? `${p.id}#${count}` : p.id });
  }
  return out;
}

function pickWeighted<T>(list: readonly T[], trait: Trait, aff: Affinity, rand: Rand, label: (x: T) => string = String): T {
  const weights = list.map((x) => Math.exp(1.2 * Math.tanh((aff.get(traitKey(trait, label(x))) ?? 0) / 6)));
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) {
    r -= weights[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}

/** A new recipe leaning toward liked traits. About a third stay fully random, to keep discovering. */
export function steeredRecipe(aff: Affinity, rand: Rand = Math.random): Recipe {
  const base = newRecipe(rand);
  if (aff.size === 0 || rand() < 0.35) return base;
  const scene = pickWeighted(SCENES, "scene", aff, rand, (s) => s.scene);
  return {
    ...base,
    scene: scene.scene,
    outfit: pickWeighted(scene.outfits, "outfit", aff, rand),
    hair: pickWeighted(HAIR, "hair", aff, rand),
    skin: pickWeighted(SKIN, "skin", aff, rand),
    eyes: pickWeighted(EYES, "eyes", aff, rand),
    figure: pickWeighted(FIGURES, "figure", aff, rand),
    pose: pickWeighted(POSES, "pose", aff, rand),
    expression: pickWeighted(EXPRESSIONS, "expression", aff, rand),
    camera: pickWeighted(CAMERAS, "camera", aff, rand),
    lighting: pickWeighted(LIGHTING, "lighting", aff, rand),
    extra: pickWeighted(EXTRAS, "extra", aff, rand),
  };
}

/** The traits a post shares with the apps (no prompts, nothing private). */
export function publicTraits(recipe: Traits | null | undefined): Traits | null {
  if (!recipe) return null;
  const out: Traits = {};
  for (const t of TRAITS) if (typeof recipe[t] === "string" && recipe[t]) out[t] = recipe[t];
  return out;
}
