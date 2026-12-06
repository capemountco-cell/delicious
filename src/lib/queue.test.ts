import { test } from "node:test";
import assert from "node:assert/strict";
import { EventQueue, type EngagementEvent } from "./queue.ts";

test("sends in batches of the maximum size", () => {
  const sent: EngagementEvent[][] = [];
  const q = new EventQueue((b) => sent.push(b), 3);
  for (let i = 0; i < 7; i++) q.add({ post_id: String(i), type: "view" });
  assert.equal(sent.length, 2);
  assert.equal(q.size, 1);
  q.flush();
  assert.deepEqual(sent.map((b) => b.length), [3, 3, 1]);
  q.flush();
  assert.equal(sent.length, 3, "flushing an empty queue sends nothing");
});

test("drops tiny watch times", () => {
  const sent: EngagementEvent[][] = [];
  const q = new EventQueue((b) => sent.push(b));
  q.add({ post_id: "a", type: "watch", value_ms: 100 });
  q.add({ post_id: "a", type: "watch" });
  q.add({ post_id: "a", type: "watch", value_ms: 4000 });
  q.flush();
  assert.equal(sent[0].length, 1);
});
