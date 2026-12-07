// Run: node --experimental-strip-types --test server/delicious-app/recommend.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { newRecipe, SCENES } from "./recipe.ts";
import { addSignal, learn, match, quality, rank, recencyWeight, rerankUpcoming, seenPenalty, signalWeight, similarity, steeredRecipe, unit } from "./recommend.ts";

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const NOW = Date.parse("2026-12-06T12:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

test("passive watching: under 3 seconds is a no, watching through is a yes", () => {
  assert.ok(signalWeight("watch", 1200, 6000) < -1);
  assert.ok(signalWeight("watch", 2900, 10000) < 0, "under 3 s on a 10 s video");
  assert.ok(signalWeight("watch", 5000, 10000) > 0, "half of a 10 s video");
  assert.ok(signalWeight("watch", 10000, 10000) > signalWeight("watch", 5000, 10000), "longer is better");
  assert.ok(signalWeight("watch", 6000) >= 1.4, "default duration is 6 s");
  assert.ok(signalWeight("watch", 2000, 2000) > 0, "a whole very short clip is not a skip");
});

test("explicit signals: like, share and voice are positive; unlike cancels; not interested is strongly negative", () => {
  assert.equal(signalWeight("like") + signalWeight("unlike"), 0);
  assert.ok(signalWeight("audio") > 0 && signalWeight("share") > signalWeight("audio"));
  assert.ok(signalWeight("not_interested") < -signalWeight("like"));
  assert.equal(signalWeight("view"), 0);
});

test("recent behaviour counts most", () => {
  assert.equal(recencyWeight(ago(60_000), NOW) > 1.9, true);
  assert.ok(recencyWeight(ago(3 * 86_400_000), NOW) < 0.51);
  assert.equal(recencyWeight(null, NOW), 1);
});

test("a liked post's traits score higher; quick skips push them down", () => {
  const r = newRecipe(seeded(1));
  assert.ok(match(r, learn([{ type: "like", recipe: r }], NOW)) > 3);
  assert.ok(match(r, learn([{ type: "watch", value_ms: 800, recipe: r }, { type: "watch", value_ms: 900, recipe: r }], NOW)) < 0);
  assert.equal(match(r, learn([{ type: "like", recipe: r }, { type: "unlike", recipe: r }], NOW)), 0);
});

test("popular posts rank first for a brand-new viewer", () => {
  const at = ago(3_600_000);
  const posts = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, recipe: newRecipe(seeded(i + 20)), at }));
  const popularity = new Map([["p3", { views: 20, likes: 12, completes: 30, shares: 3, audio_plays: 4 }]]);
  assert.equal(rank(posts, new Map(), new Set(), "new-viewer", { now: NOW, popularity })[0].id, "p3");
  assert.ok(quality({ views: 10, likes: 0, completes: 0, shares: 0, audio_plays: 0, quick_skips: 10 }) < 0);
});

test("ranking puts posts like the ones you liked first, and seen posts last", () => {
  const at = ago(3_600_000);
  const pool = SCENES[0];
  const liked = { ...newRecipe(seeded(3)), scene: pool.scene, outfit: pool.outfits[0] };
  const aff = learn([{ type: "like", recipe: liked }, { type: "like", recipe: liked }], NOW);
  const similar = { id: "similar", recipe: { ...newRecipe(seeded(4)), scene: liked.scene, outfit: liked.outfit, hair: liked.hair }, at };
  const other = { id: "other", recipe: { ...newRecipe(seeded(5)), scene: SCENES[5].scene, outfit: SCENES[5].outfits[0] }, at };
  const seenOne = { id: "seen", recipe: { ...liked }, at };
  const order = rank([other, seenOne, similar], aff, new Set(["seen"]), "device-a", { now: NOW }).map((p) => p.id);
  assert.equal(order[0], "similar");
  assert.equal(order.at(-1), "seen");
});

test("consecutive posts are kept different, and every fifth slot explores", () => {
  const at = ago(3_600_000);
  const fav = { ...newRecipe(seeded(8)), scene: SCENES[1].scene, outfit: SCENES[1].outfits[0] };
  const aff = learn([{ type: "like", recipe: fav }, { type: "like", recipe: fav }, { type: "like", recipe: fav }], NOW);
  const twins = Array.from({ length: 6 }, (_, i) => ({ id: `twin${i}`, recipe: { ...newRecipe(seeded(30 + i)), scene: fav.scene, outfit: fav.outfit }, at }));
  const others = Array.from({ length: 6 }, (_, i) => {
    const s = SCENES[6 + i];
    return { id: `other${i}`, recipe: { ...newRecipe(seeded(60 + i)), scene: s.scene, outfit: s.outfits[0] }, at };
  });
  const order = rank([...twins, ...others], aff, new Set(), "dev", { now: NOW });
  for (let i = 2; i < 6; i++) {
    const run = order.slice(i - 2, i + 1).every((p) => p.id.startsWith("twin"));
    assert.ok(!run, "never three near-identical posts in a row");
  }
  assert.ok(order[0].id.startsWith("twin"), "the best match still comes first");
  assert.ok(order[4].id.startsWith("other"), "slot five explores");
  assert.ok(similarity(twins[0].recipe, twins[1].recipe) > 0.4);
});

test("re-ranking after a swipe moves similar posts up and skipped looks down, instantly", () => {
  const at = ago(60_000);
  const a = { ...newRecipe(seeded(40)), scene: SCENES[3].scene, outfit: SCENES[3].outfits[0] };
  const b = { ...newRecipe(seeded(41)), scene: SCENES[9].scene, outfit: SCENES[9].outfits[0] };
  const upcoming = [
    { id: "like-b", recipe: { ...newRecipe(seeded(42)), scene: b.scene, outfit: b.outfit, hair: b.hair }, at, score: 1 },
    { id: "like-a", recipe: { ...newRecipe(seeded(43)), scene: a.scene, outfit: a.outfit, hair: a.hair }, at, score: 0.5 },
  ];
  const session = new Map();
  addSignal(session, { type: "watch", value_ms: 900, duration_ms: 6000, recipe: b, at }, NOW); // skipped b in under 3 s
  addSignal(session, { type: "like", recipe: a, at }, NOW); // liked a
  assert.deepEqual(rerankUpcoming(upcoming, session, [], "dev").map((p) => p.id), ["like-a", "like-b"]);
});

test("ranking is stable for the same viewer and inputs", () => {
  const at = ago(0);
  const posts = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, recipe: newRecipe(seeded(i + 10)), at }));
  const a = rank(posts, new Map(), new Set(), "dev", { now: NOW }).map((p) => p.id);
  const b = rank(posts, new Map(), new Set(), "dev", { now: NOW }).map((p) => p.id);
  assert.deepEqual(a, b);
  assert.ok(unit("x") >= 0 && unit("x") < 1);
});

test("new recipes lean toward liked traits but keep exploring", () => {
  const target = SCENES[2].scene;
  const aff = new Map([[`scene:${target}`, 60]]);
  const rand = seeded(7);
  let hits = 0;
  for (let i = 0; i < 1000; i++) {
    const r = steeredRecipe(aff, rand);
    if (r.scene === target) hits++;
    assert.ok(SCENES.find((s) => s.scene === r.scene)!.outfits.includes(r.outfit), "outfit still matches its scene");
  }
  const share = hits / 1000;
  assert.ok(share > 0.12 && share < 0.6, `liked scene share ${share}`);
});

test("people who liked this also liked that: co-engaged posts rise", async () => {
  const { coEngagement } = await import("./recommend.ts");
  const all = [
    { device_id: "a", post_id: "x", weight: 3 }, { device_id: "a", post_id: "y", weight: 3 },
    { device_id: "b", post_id: "x", weight: 3 }, { device_id: "b", post_id: "y", weight: 4 },
    { device_id: "c", post_id: "z", weight: 3 },
    { device_id: "me", post_id: "x", weight: 3 },
  ];
  const co = coEngagement(all, new Map([["x", 3]]));
  assert.ok((co.get("y") ?? 0) > 0.5, `y ${co.get("y")}`);
  assert.equal(co.get("z") ?? 0, 0);
  const posts = ["y", "z"].map((id) => ({ id, recipe: null, at: new Date().toISOString() }));
  const ranked = rank(posts, new Map(), new Set(), "s", { co });
  assert.equal(ranked[0].id, "y");
});

test("feedback fatigue: look-alikes of a dismissed post are held back, then recover", async () => {
  const { fatigue, FATIGUE_DAYS } = await import("./recommend.ts");
  const look = { scene: "rooftop", outfit: "red dress", hair: "black bob", skin: "olive", figure: "athletic", pose: "leaning" };
  const now = Date.parse("2026-06-01T00:00:00Z");
  const fresh = [{ recipe: look, at: new Date(now - 60_000).toISOString() }];
  assert.ok(fatigue(look, fresh, now) > 0.95);
  assert.ok(fatigue({ ...look, scene: "beach", outfit: "linen", hair: "red curls" }, fresh, now) < fatigue(look, fresh, now));
  const half = [{ recipe: look, at: new Date(now - (FATIGUE_DAYS / 2) * 86_400_000).toISOString() }];
  assert.ok(Math.abs(fatigue(look, half, now) - 0.5) < 0.01);
  const old = [{ recipe: look, at: new Date(now - (FATIGUE_DAYS + 1) * 86_400_000).toISOString() }];
  assert.equal(fatigue(look, old, now), 0);
});

test("one scene doesn't fill a page: repeats are cut more each time, down to a floor", async () => {
  const { repeatPenalty, diversify } = await import("./recommend.ts");
  assert.equal(repeatPenalty(0), 0);
  assert.ok(repeatPenalty(1) < repeatPenalty(2) && repeatPenalty(2) < repeatPenalty(5) && repeatPenalty(20) <= 1.125 + 1e-9);
  const at = new Date().toISOString();
  const pool = [
    ...Array.from({ length: 4 }, (_, i) => ({ id: "r" + i, recipe: { scene: "rooftop", outfit: "o" + i, hair: "h" + i }, at, score: 3 - i * 0.01 })),
    { id: "b", recipe: { scene: "beach", outfit: "ob", hair: "hb" }, at, score: 2.2 },
  ];
  const order = diversify(pool, new Map(), [], "s").map((p) => p.id);
  assert.ok(order.indexOf("b") < 3, order.join(" "));
});

test("never three look-alikes in a row, even right after liking that look", async () => {
  const t = (scene: string, outfit: string, hair = "h1") => ({ scene, outfit, hair, skin: "s", figure: "f", pose: "p" });
  const session = learn([{ type: "like", recipe: t("pool", "bikini"), at: new Date().toISOString() }]);
  for (const [k, v] of session) session.set(k, v * 2);
  const twins = [0, 1, 2, 3].map((i) => ({ id: "twin" + i, recipe: t("pool", "bikini", "t" + i), at: "", score: 2 }));
  const others = [0, 1, 2, 3].map((i) => ({ id: "other" + i, recipe: t("s" + i, "o" + i, "x" + i), at: "", score: 1.5 }));
  const order = rerankUpcoming([...twins, ...others], session, [], "dev", 0).map((p) => p.id);
  assert.ok(order[0].startsWith("twin"));
  for (let i = 2; i < order.length; i++) assert.ok(!order.slice(i - 2, i + 1).every((id) => id.startsWith("twin")), order.join(" "));
});

test("the feed never ends: posts come round again, never within the last 8, each with its own key", async () => {
  const { extendFeed, REPEAT_GAP } = await import("./recommend.ts");
  const ids = Array.from({ length: 10 }, (_, i) => "p" + i);
  let list = extendFeed([], ids.map((id) => ({ id })));
  assert.deepEqual(list.map((p) => p.key), ids);
  // The server sends the two just seen first: skipped. Everything else comes round, 8+ swipes apart.
  list = extendFeed(list, ["p9", "p8", ...ids].map((id) => ({ id })));
  assert.deepEqual(list.slice(10).map((p) => p.key), ids.map((id) => id + "#1"));
  for (let i = REPEAT_GAP; i < list.length; i++) {
    const window = list.slice(i - REPEAT_GAP, i).map((p) => p.id);
    assert.ok(!window.includes(list[i].id), `repeat too soon at ${i}`);
  }
  assert.equal(new Set(list.map((p) => p.key)).size, list.length, "keys are unique");
});

test("re-ranking keeps both copies of a post that's in the queue twice", () => {
  const at = new Date().toISOString();
  const queue = [
    { id: "a", key: "a", recipe: { scene: "pool" }, at, score: 1 },
    { id: "b", key: "b", recipe: { scene: "beach" }, at, score: 2 },
    { id: "a", key: "a#1", recipe: { scene: "pool" }, at, score: 1 },
  ];
  const out = rerankUpcoming(queue, new Map(), [], "s");
  assert.deepEqual(out.map((p) => p.key).sort(), ["a", "a#1", "b"]);
});

test("seen posts come back least recently seen first, always after anything new", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const at = new Date(now - 3600_000).toISOString();
  const posts = ["a", "b", "c", "n"].map((id) => ({ id, recipe: null, at }));
  const seenAt = new Map([["a", now - 60_000], ["b", now - 30 * 3600_000], ["c", now - 4 * 3600_000]]);
  const order = rank(posts, new Map(), new Set(["a", "b", "c"]), "dev", { now, seenAt }).map((p) => p.id);
  assert.deepEqual(order, ["n", "b", "c", "a"]);
  assert.ok(seenPenalty(now - 60_000, now) > seenPenalty(now - 48 * 3600_000, now));
  assert.ok(seenPenalty(now - 48 * 3600_000, now) >= 12);
});

test("a post seen many times drops below one seen once at the same time", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const at = new Date(now - 3600_000).toISOString();
  const posts = [{ id: "fav", recipe: null, at }, { id: "once", recipe: null, at }];
  const seenAt = new Map([["fav", now - 11 * 3600_000], ["once", now - 11 * 3600_000]]);
  const seenCount = new Map([["fav", 10], ["once", 1]]);
  const order = rank(posts, new Map(), new Set(["fav", "once"]), "dev", { now, seenAt, seenCount }).map((p) => p.id);
  assert.deepEqual(order, ["once", "fav"]);
});

test("a strong favourite seen many times doesn't open the feed every time", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const at = new Date(now - 3600_000).toISOString();
  const fav = { scene: "beach", outfit: "bikini", hair: "red", skin: "tan", figure: "curvy", pose: "wink" };
  const other = { scene: "cafe", outfit: "sweater", hair: "black", skin: "fair", figure: "slim", pose: "smile" };
  const aff = learn(Array.from({ length: 12 }, () => ({ type: "complete", recipe: fav })));
  const posts = [{ id: "fav", recipe: fav, at }, ...[1, 2, 3, 4, 5].map((n) => ({ id: `p${n}`, recipe: other, at }))];
  const seen = new Set(posts.map((p) => p.id));
  const seenAt = new Map(posts.map((p) => [p.id, now - 60_000]));
  const seenCount = new Map(posts.map((p) => [p.id, p.id === "fav" ? 10 : 5]));
  let first = 0;
  for (let i = 0; i < 50; i++) {
    if (rank(posts, aff, seen, "dev", { now, seenAt, seenCount, jitter: Math.random })[0].id === "fav") first++;
  }
  assert.ok(first < 10, `favourite led ${first} of 50 opens`);
});
