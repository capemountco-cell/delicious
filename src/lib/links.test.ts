// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalKey, compact, displayHost, extractURL, formatDuration } from "./links.ts";

test("finds a link inside text", () => {
  assert.equal(extractURL("look at this https://example.com/clip.mp4 so good")?.toString(), "https://example.com/clip.mp4");
  assert.equal(extractURL("(https://example.com/a).")?.toString(), "https://example.com/a");
  assert.equal(extractURL("https://en.wikipedia.org/wiki/Foo_(bar)")?.pathname, "/wiki/Foo_(bar)");
});

test("bare domains only as a single word", () => {
  assert.equal(extractURL("example.com/clip")?.toString(), "https://example.com/clip");
  assert.equal(extractURL("hello example.com"), null);
  assert.equal(extractURL("me@example.com"), null);
  assert.equal(extractURL(""), null);
  assert.equal(extractURL("ftp://example.com"), null);
  assert.equal(extractURL("localhost"), null);
});

test("canonical key ignores www, fragment and trailing slash", () => {
  const a = canonicalKey(new URL("https://www.Reddit.com/r/x/comments/1/"));
  const b = canonicalKey(new URL("http://reddit.com/r/x/comments/1#top"));
  assert.equal(a, b);
  assert.equal(displayHost("M.Example.com"), "example.com");
  assert.notEqual(canonicalKey(new URL("https://a.com/x?v=1")), canonicalKey(new URL("https://a.com/x?v=2")));
});

test("number formatting", () => {
  assert.equal(formatDuration(42_000), "42s");
  assert.equal(formatDuration(12 * 60_000), "12m");
  assert.equal(formatDuration(3.4 * 3_600_000), "3.4h");
  assert.equal(compact(999), "999");
  assert.equal(compact(1234), "1.2K");
  assert.equal(compact(25_000), "25K");
  assert.equal(compact(2_000_000), "2M");
});
