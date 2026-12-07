// Run: node --experimental-strip-types --test server/delicious-api/parse.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonicalKey, decodeEntities, extractFromHTML, isBlockedHost, parseReddit, parseTikTok, parseX,
  redditJSONURL, streamableAPI, tiktokAPI, vReddit, xAPI,
} from "./parse.ts";

const page = new URL("https://videos.example.com/gallery/today");

test("html: og, video/source tags, links and escaped script URLs", () => {
  const html = `
    <meta property="og:title" content="Sunday &amp; Pasta"><meta property="og:image" content="/c.jpg">
    <meta property="og:video" content="https://www.youtube.com/embed/x">
    <video poster="p.jpg" src="clips/one.mp4"></video>
    <source src="/two.webm" type="video/webm"><source src="/m.mpd" type="application/dash+xml"><source src="/m2.mpd"><source src="/two.mp4">
    <a href="three.MOV">3</a>
    <script>{"u":"https:\\/\\/cdn.example.com\\/4.m3u8?a=1\\u0026b=2"}</script>
    <script>"https://videos.example.com/gallery/clips/one.mp4"</script>`;
  const r = extractFromHTML(html, page);
  assert.equal(r.title, "Sunday & Pasta");
  assert.deepEqual(r.videos.map((v) => v.url), [
    "https://videos.example.com/gallery/clips/one.mp4",
    "https://videos.example.com/two.mp4",
    "https://videos.example.com/gallery/three.MOV",
    "https://cdn.example.com/4.m3u8?a=1&b=2",
  ]);
  assert.equal(r.videos[0].poster, "https://videos.example.com/gallery/p.jpg");
});

test("reddit", () => {
  assert.equal(redditJSONURL(new URL("https://reddit.com/r/aww/top/?t=week"))!.toString(), "https://www.reddit.com/r/aww/top.json?t=week&raw_json=1&limit=100");
  assert.equal(vReddit(new URL("https://v.redd.it/abc"))!.url, "https://v.redd.it/abc/HLSPlaylist.m3u8");
  const r = parseReddit({ kind: "Listing", data: { children: [
    { kind: "t3", data: { title: "A", subreddit_name_prefixed: "r/aww", secure_media: { reddit_video: { hls_url: "https://v.redd.it/a/HLSPlaylist.m3u8" } } } },
    { kind: "t3", data: { title: "B", subreddit_name_prefixed: "r/aww", url: "https://i.imgur.com/z.gifv" } },
    { kind: "t3", data: { title: "C", subreddit_name_prefixed: "r/aww", url: "https://i.redd.it/pic.jpg" } },
  ] } });
  assert.equal(r.title, "r/aww");
  assert.deepEqual(r.videos.map((v) => v.url), ["https://v.redd.it/a/HLSPlaylist.m3u8", "https://i.imgur.com/z.mp4"]);
});

test("x, streamable, tiktok", () => {
  assert.equal(xAPI(new URL("https://x.com/a/status/123?s=2")), "https://api.fxtwitter.com/status/123");
  assert.equal(xAPI(new URL("https://example.com/a/status/1")), null);
  const x = parseX({ tweet: { text: "hi", author: { name: "C" }, media: { videos: [{ type: "video", url: "https://video.twimg.com/a.mp4" }] } } }, "https://x.com/a/status/1");
  assert.equal(x.title, "C: hi");
  assert.equal(x.videos.length, 1);
  assert.equal(streamableAPI(new URL("https://streamable.com/e/abc")), "https://api.streamable.com/videos/abc");
  assert.equal(tiktokAPI(new URL("https://www.tiktok.com/@chef")), "https://www.tikwm.com/api/user/posts?unique_id=chef&count=35");
  const t = parseTikTok({ data: { videos: [{ play: "/video/media/play/1.mp4" }] } }, new URL("https://www.tiktok.com/@chef"));
  assert.equal(t.title, "@chef");
  assert.equal(t.videos[0].url, "https://www.tikwm.com/video/media/play/1.mp4");
});

test("safety and helpers", () => {
  for (const h of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.0.1", "169.254.169.254", "172.20.0.1", "intranet", "[::1]", "db.internal"]) assert.ok(isBlockedHost(h), h);
  for (const h of ["example.com", "8.8.8.8", "v.redd.it"]) assert.ok(!isBlockedHost(h), h);
  assert.equal(canonicalKey("http://www.a.com/x/#y"), canonicalKey("https://a.com/x"));
  assert.equal(decodeEntities("a &amp;amp; &#39;b&#x27; &lt;c&gt;"), "a &amp; 'b' <c>");
});
