// Run: node --experimental-strip-types --test server/delicious-app/recommend.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { newRecipe, SCENES } from "./recipe.ts";
import { learn, match, rank, signalWeight, steeredRecipe, unit } from "./recommend.ts";

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test("likes count most, unlikes cancel them, quick skips count a little against", () => {
  assert.equal(signalWeight("like"), 3);
  assert.equal(signalWeight("like") + signalWeight("unlike"), 0);
  assert.ok(signalWeight("watch", 500) < 0);
  assert.ok(signalWeight("watch", 8000) > 0);
  assert.equal(signalWeight("view"), 0);
});

test("a liked post's traits score higher than others", () => {
  const liked = newRecipe(seeded(1));
  const aff = learn([{ type: "like", recipe: liked }]);
  assert.ok(match(liked, aff) > 3);
  assert.equal(match(newRecipe(seeded(99)), new Map()), 0);
  const unliked = learn([{ type: "like", recipe: liked }, { type: "unlike", recipe: liked }]);
  assert.equal(match(liked, unliked), 0);
});

test("ranking puts posts like the ones you liked first, and seen posts last", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  const at = new Date(now - 3_600_000).toISOString();
  const pool = SCENES[0];
  const liked = { ...newRecipe(seeded(3)), scene: pool.scene, outfit: pool.outfits[0] };
  const aff = learn([{ type: "like", recipe: liked }, { type: "like", recipe: liked }]);
  const similar = { id: "similar", recipe: { ...newRecipe(seeded(4)), scene: liked.scene, outfit: liked.outfit, hair: liked.hair }, at };
  const other = { id: "other", recipe: { ...newRecipe(seeded(5)), scene: SCENES[5].scene, outfit: SCENES[5].outfits[0] }, at };
  const seenOne = { id: "seen", recipe: { ...liked }, at };
  const order = rank([other, seenOne, similar], aff, new Set(["seen"]), "device-a", now).map((p) => p.id);
  assert.equal(order[0], "similar");
  assert.equal(order.at(-1), "seen");
});

test("ranking is stable for the same viewer and inputs", () => {
  const at = new Date().toISOString();
  const posts = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, recipe: newRecipe(seeded(i + 10)), at }));
  const a = rank(posts, new Map(), new Set(), "dev", Date.parse(at)).map((p) => p.id);
  const b = rank(posts, new Map(), new Set(), "dev", Date.parse(at)).map((p) => p.id);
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
  assert.ok(share > 0.12 && share < 0.6, `liked scene share ${share}`); // random would be about 0.07
});
