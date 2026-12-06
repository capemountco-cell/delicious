import { useEffect, useState } from "react";
import { postsByID, type Post } from "../lib/api.ts";
import { useLiked } from "../lib/store.ts";
import { Bookmark, Close, Heart } from "../icons.tsx";
import { PostPage } from "./Feed.tsx";
import { Pager } from "./Pager.tsx";

/** Saved: every post you've liked, newest first. Tap one to watch them full screen. */
export default function SavedView() {
  const [liked] = useLiked();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ list: Post[]; start: number } | null>(null);
  const ids = [...liked].reverse();
  const key = ids.join(",");

  useEffect(() => {
    let live = true;
    // Show what we already have straight away; fetch only posts we don't know yet.
    setPosts((old) => (old ? ids.map((id) => old.find((p) => p.id === id)).filter((p): p is Post => !!p) : old));
    postsByID(ids)
      .then((r) => live && (setPosts(r.posts), setError(null)))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <>
      <div className="screen">
        <p className="eyebrow">Delicious</p>
        <h1>Saved</h1>
        {error && !posts?.length && <p className="error" role="alert">{error}</p>}
        {posts === null && ids.length > 0 && !error ? (
          <div className="empty"><div className="loader" style={{ margin: "0 auto" }} aria-label="Loading" /></div>
        ) : posts?.length ? (
          <>
            <h2 className="eyebrow">{posts.length} liked</h2>
            <div className="grid">
              {posts.map((p, i) => (
                <button key={p.id} className="card" onClick={() => setOpen({ list: posts, start: i })} aria-label={`Open liked post ${i + 1}`}>
                  {p.image_url ? <img src={p.image_url} alt="" loading="lazy" /> : <div className="placeholder-art"><Bookmark /></div>}
                  <div className="shade" />
                  <Heart className="card-heart" aria-hidden />
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="empty">
            <Heart />
            <p className="hint">Posts you like show up here. Double-tap or tap the heart on anything in the feed.</p>
          </div>
        )}
      </div>
      {open && (
        <div className="overlay no-tabs">
          <div className="topbar">
            <button className="circle blur start" aria-label="Close" onClick={() => setOpen(null)}><Close /></button>
          </div>
          <Pager items={open.list} keyOf={(p) => p.id} start={open.start} render={(p, isCurrent) => <PostPage post={p} active={isCurrent} />} />
        </div>
      )}
    </>
  );
}
