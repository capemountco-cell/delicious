// Learns what people like from their engagement, then uses it two ways:
//  * ranking: each viewer's feed is ordered by how well a post's traits match what they liked;
//  * steering: new posts are generated with traits everyone likes more often (with room to explore).
// Pure functions (no I/O) so they can be unit-tested with Node.
import { CAMERAS, EXPRESSIONS, EXTRAS, EYES, FIGURES, HAIR, LIGHTING, newRecipe, POSES, SCENES, SKIN, type Rand, type Recipe } from "./recipe.ts";

export const TRAITS = ["scene", "outfit", "hair", "skin", "eyes", "figure", "pose", "expression", "camera", "lighting", "extra"] as const;
type Trait = (typeof TRAITS)[number];

/** How much each trait counts when matching a post to someone's taste. */
const TRAIT_WEIGHT: Record<Trait, number> = {
  scene: 1.2, outfit: 1.2, hair: 1, figure: 1, skin: 0.8, pose: 0.7, expression: 0.6, eyes: 0.5, lighting: 0.5, camera: 0.4, extra: 0.3,
};

export type Signal = { type: string; value_ms?: number | null; recipe?: Partial<Recipe> | null };
export type Affinity = Map<string, number>;

/** A like counts most; a quick skip (under 1.5 s on screen) counts a little against. */
export function signalWeight(type: string, valueMs?: number | null): number {
  switch (type) {
    case "like": return 3;
    case "unlike": return -3;
    case "share": return 2;
    case "complete": return 1;
    case "watch": {
      const ms = valueMs ?? 0;
      return ms < 1500 ? -0.3 : Math.min(ms / 8000, 1) * 0.8;
    }
    default: return 0;
  }
}

const traitKey = (t: string, v: unknown) => `${t}:${v}`;

/** Adds up the signals into a score per trait value ("hair:copper-red hair…" → 4.6). */
export function learn(signals: Signal[]): Affinity {
  const aff: Affinity = new Map();
  for (const s of signals) {
    const w = signalWeight(s.type, s.value_ms);
    if (!w || !s.recipe) continue;
    for (const t of TRAITS) {
      const v = s.recipe[t];
      if (typeof v === "string" && v) aff.set(traitKey(t, v), (aff.get(traitKey(t, v)) ?? 0) + w);
    }
  }
  return aff;
}

/** A stable number in [0, 1) for a string, so exploration doesn't reshuffle between pages. */
export function unit(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h / 2 ** 32;
}

/** How well a recipe matches a taste, roughly -5..5. */
export function match(recipe: Partial<Recipe> | null | undefined, aff: Affinity): number {
  if (!recipe) return 0;
  let s = 0;
  for (const t of TRAITS) {
    const v = recipe[t];
    if (typeof v === "string") s += TRAIT_WEIGHT[t] * Math.tanh((aff.get(traitKey(t, v)) ?? 0) / 3);
  }
  return s;
}

export type Candidate = { id: string; recipe: Partial<Recipe> | null; at: string };

/**
 * Orders posts for one viewer: taste match, plus a boost for new posts, minus posts they've
 * already seen, plus a little stable randomness so the feed keeps exploring.
 */
export function rank<T extends Candidate>(posts: T[], aff: Affinity, seen: Set<string>, seed: string, now = Date.now()): T[] {
  const scored = posts.map((p) => {
    const ageHours = Math.max(0, (now - Date.parse(p.at)) / 3_600_000) || 0;
    const score = match(p.recipe, aff) + 1.5 * Math.exp(-ageHours / 48) - (seen.has(p.id) ? 10 : 0) + 0.9 * unit(seed + p.id);
    return { p, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.p);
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
