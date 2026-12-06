import { useState } from "react";
import { parseLink } from "../lib/api.ts";
import { canonicalKey, displayHost, extractURL } from "../lib/links.ts";
import { bookmarks, saveBookmarks, useBookmarks, useSoundOn, type Bookmark } from "../lib/store.ts";
import { Bookmark as BookmarkIcon, Clipboard, Close, Link, Trash } from "../icons.tsx";
import { Pager } from "./Pager.tsx";

/** Saved links: paste a link, it opens as a full-screen vertical feed of its videos. */
export default function SavedView() {
  const [list] = useBookmarks();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Bookmark | null>(null);

  async function add(input: string) {
    const url = extractURL(input);
    if (!url) {
      setError("That doesn't look like a link.");
      return;
    }
    setError(null);
    const key = canonicalKey(url);
    const existing = bookmarks().find((b) => b.key === key);
    if (existing) {
      setText("");
      setOpen(existing);
      return;
    }
    setBusy(true);
    try {
      const res = await parseLink(url.toString());
      if (!res.videos?.length) throw new Error("No playable videos found at that link.");
      const b: Bookmark = { id: crypto.randomUUID(), key, source: url.toString(), title: res.title || displayHost(url.hostname), videos: res.videos, createdAt: new Date().toISOString(), lastIndex: 0 };
      saveBookmarks([b, ...bookmarks()]);
      setText("");
      setOpen(b);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function paste() {
    try {
      const t = await navigator.clipboard.readText();
      setText(t);
      if (t.trim()) add(t);
    } catch {
      setError("Paste the link into the box instead.");
    }
  }

  function remove(id: string) {
    saveBookmarks(bookmarks().filter((b) => b.id !== id));
  }

  return (
    <>
      <div className="screen">
        <p className="eyebrow">Delicious</p>
        <h1>Saved</h1>
        <form className="field glass" onSubmit={(e) => { e.preventDefault(); add(text); }}>
          <Link style={{ width: 20, height: 20, color: "var(--tertiary)", flex: "none" }} aria-hidden />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a link" inputMode="url" autoCapitalize="off" autoCorrect="off" aria-label="Link" />
          {text.trim() ? (
            <button className="pill small" disabled={busy} type="submit">{busy ? "Opening…" : "Open"}</button>
          ) : (
            <button className="pill small" type="button" onClick={paste}><Clipboard style={{ width: 18, height: 18 }} /> Paste</button>
          )}
        </form>
        {error && <p className="error" role="alert">{error}</p>}

        {list.length ? (
          <>
            <h2 className="eyebrow">{list.length} saved</h2>
            <div className="grid">
              {list.map((b) => (
                <div key={b.id} className="card">
                  <button style={{ position: "absolute", inset: 0 }} onClick={() => setOpen(b)} aria-label={`Open ${b.title}`}>
                    {b.videos[0]?.poster ? <img src={b.videos[0].poster} alt="" loading="lazy" /> : <div className="placeholder-art"><BookmarkIcon /></div>}
                    <div className="shade" />
                    <div className="meta">
                      <div className="title">{b.title}</div>
                      <div className="sub">{displayHost(new URL(b.source).hostname)} · {b.videos.length} {b.videos.length === 1 ? "video" : "videos"}</div>
                    </div>
                  </button>
                  <button className="circle blur corner" aria-label={`Remove ${b.title}`} onClick={() => remove(b.id)}><Trash /></button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="empty">
            <BookmarkIcon />
            <p className="hint">Paste a link from Reddit, X, TikTok, Streamable or any page with a video. It opens full screen, and it's saved here.</p>
          </div>
        )}
      </div>
      {open && <LinkPlayer bookmark={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function LinkPlayer({ bookmark, onClose }: { bookmark: Bookmark; onClose: () => void }) {
  const [index, setIndex] = useState(bookmark.lastIndex);
  const [soundOn] = useSoundOn();
  function onIndex(i: number) {
    setIndex(i);
    saveBookmarks(bookmarks().map((b) => (b.id === bookmark.id ? { ...b, lastIndex: i } : b)));
  }
  return (
    <div className="overlay no-tabs">
      <div className="topbar">
        <button className="circle blur start" aria-label="Close" onClick={onClose}><Close /></button>
        <span className="counter blur end" aria-live="polite">{index + 1} / {bookmark.videos.length}</span>
      </div>
      <Pager
        items={bookmark.videos}
        keyOf={(v) => v.url}
        start={Math.min(bookmark.lastIndex, bookmark.videos.length - 1)}
        onIndex={onIndex}
        render={(v, active) => <LinkVideo url={v.url} poster={v.poster} active={active} muted={!soundOn} />}
      />
    </div>
  );
}

function LinkVideo({ url, poster, active, muted }: { url: string; poster?: string; active: boolean; muted: boolean }) {
  const [paused, setPaused] = useState(false);
  return (
    <video
      className="media"
      src={url}
      poster={poster}
      loop
      playsInline
      muted={muted}
      preload={active ? "auto" : "metadata"}
      style={{ objectFit: "contain" }}
      ref={(v) => {
        if (!v) return;
        v.muted = muted;
        if (active && !paused) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
        else v.pause();
      }}
      onClick={() => setPaused((p) => !p)}
    />
  );
}
