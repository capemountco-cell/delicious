// Run: node --experimental-strip-types --test server/delicious-app/recipe.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { imagePrompt, VOICE_LINES, voiceLine, motionPrompt, newRecipe, recipeFromUpload, recipeKey, SCENES, UPLOAD_DESCRIBE_PROMPT } from "./recipe.ts";

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test("recipes use a scene and an outfit that belongs to it", () => {
  const rand = seeded(7);
  for (let i = 0; i < 200; i++) {
    const r = newRecipe(rand);
    const scene = SCENES.find((s) => s.scene === r.scene);
    assert.ok(scene, "scene comes from the list");
    assert.ok(scene!.outfits.includes(r.outfit), "outfit matches its scene");
  }
});

test("recipe keys are stable and almost never collide", () => {
  const rand = seeded(42);
  const keys = new Set<string>();
  for (let i = 0; i < 5000; i++) keys.add(recipeKey(newRecipe(rand)));
  assert.ok(keys.size > 4990, `unique keys: ${keys.size}`);
  const r = newRecipe(seeded(1));
  assert.equal(recipeKey(r), recipeKey({ ...r }));
  assert.match(recipeKey(r), /^[0-9a-f]{16}$/);
  assert.notEqual(recipeKey(r), recipeKey({ ...r, pose: r.pose + "!" }));
});

test("the key ignores motion (same still, same identity)", () => {
  const r = newRecipe(seeded(3));
  assert.equal(recipeKey(r), recipeKey({ ...r, motion: "something else" }));
});

test("image prompt keeps the character an original adult and the image non-explicit", () => {
  const r = newRecipe(seeded(9));
  const p = imagePrompt(r);
  assert.match(p, /original adult woman/);
  assert.match(p, /must not resemble any real person/);
  assert.match(p, /non-explicit/);
  for (const part of [r.scene, r.outfit, r.pose, r.hair, r.lighting]) assert.ok(p.includes(part));
});

test("uploads keep the scene but always get a new character", () => {
  const r = recipeFromUpload({ setting: "a sunlit loft", outfit: "a yellow sundress", pose: "", camera: "  ", lighting: "soft dusk light" }, seeded(5));
  assert.equal(r.scene, "a sunlit loft");
  assert.equal(r.outfit, "a yellow sundress");
  assert.equal(r.lighting, "soft dusk light");
  assert.ok(r.pose.length > 0 && r.camera.length > 0, "empty fields fall back to random ones");
  assert.equal(r.fromUpload, true);
  assert.ok(r.hair && r.skin && r.eyes && r.age);
  const long = recipeFromUpload({ setting: "x".repeat(1000) }, seeded(5));
  assert.equal(long.scene.length, 240);
});

test("motion and copy prompts stay clothed and PG-13", () => {
  const r = newRecipe(seeded(11));
  assert.match(motionPrompt(r), /fully clothed/);
  assert.ok(VOICE_LINES.includes(voiceLine(seeded(2))));
  assert.ok(VOICE_LINES.every((l) => l.length > 0 && l.length <= 220));
  assert.match(UPLOAD_DESCRIBE_PROMPT, /possible_minor/);
  assert.match(UPLOAD_DESCRIBE_PROMPT, /Never describe the person's face/);
});
