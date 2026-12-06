// Batches engagement events and sends them in groups (at most 50 per request, like the server accepts).

export type EngagementEvent = {
  post_id: string;
  type: "view" | "watch" | "complete" | "like" | "unlike" | "share" | "audio" | "not_interested";
  value_ms?: number;
  /** Length of the video, so the server can tell a quick skip from watching it through. */
  duration_ms?: number;
};

export class EventQueue {
  private items: EngagementEvent[] = [];
  private send: (batch: EngagementEvent[]) => void;
  private max: number;

  constructor(send: (batch: EngagementEvent[]) => void, max = 50) {
    this.send = send;
    this.max = max;
  }

  add(e: EngagementEvent): void {
    if (e.type === "watch" && (!e.value_ms || e.value_ms < 300)) return; // ignore flicks past a post
    this.items.push(e);
    if (this.items.length >= this.max) this.flush();
  }

  get size(): number {
    return this.items.length;
  }

  flush(): void {
    while (this.items.length) this.send(this.items.splice(0, this.max));
  }
}
