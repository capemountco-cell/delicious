// What this viewer has done in this session, learned on the spot. The feed re-ranks the posts not yet
// on screen after every swipe, like, voice press or "not interested", so the next few are curated
// immediately (the server also learns from the same events for the next page and future visits).
import { addSignal, type Affinity, type Traits } from "../../server/delicious-app/recommend.ts";
import type { Post } from "./api.ts";
import { events } from "./api.ts";
import type { EngagementEvent } from "./queue.ts";

export const session: Affinity = new Map();
/** Traits of the last posts on screen, so the next ones look different. */
export const recentTraits: Traits[] = [];

type Listener = (strong: boolean) => void;
const listeners = new Set<Listener>();
export function onTaste(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Records an interaction: sent to the server (unless `localOnly`, for events the server logs itself,
 * like voice plays) and learned here at once. Strong signals are sent right away.
 */
export function track(post: Post, e: Omit<EngagementEvent, "post_id">, opts: { localOnly?: boolean } = {}): void {
  if (!opts.localOnly) events.add({ ...e, post_id: post.id });
  addSignal(session, { type: e.type, value_ms: e.value_ms, duration_ms: e.duration_ms, recipe: post.traits ?? null, at: new Date().toISOString() });
  const strong = e.type === "like" || e.type === "unlike" || e.type === "not_interested" || e.type === "share" || e.type === "audio";
  if (strong) events.flush();
  if (e.type === "view" && post.traits) {
    recentTraits.push(post.traits);
    if (recentTraits.length > 2) recentTraits.shift();
  }
  if (e.type !== "view") listeners.forEach((fn) => fn(strong));
}
