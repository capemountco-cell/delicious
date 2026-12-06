import { useCallback, useEffect, useRef, useState } from "react";
import { events, loadFeed, voiceFor, type Post } from "../lib/api.ts";
import { compact } from "../lib/links.ts";
import { useLiked, useSoundOn } from "../lib/store.ts";
import { Heart, Play, Share, Stop, Voice } from "../icons.tsx";
import { Pager } from "./Pager.tsx";

/** The main, auto-generated feed. */
export default function FeedView({ active }: { active: boolean }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [next, setNext] = useState<string | null | undefined>(undefined);
  const have = useRef<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const loading = useRef(false);

  const more = useCallback(async () => {
    if (loading.current || next === null) return;
    loading.current = true;
    try {
      const page = await loadFeed(have.current);
      const fresh = page.posts.filter((p) => !have.current.includes(p.id));
      have.current = [...have.current, ...fresh.map((p) => p.id)];
      setPosts((old) => [...old, ...fresh]);
      setNext(fresh.length ? page.next_before : null);
      setError(null);
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      loading.current = false;
    }
  }, [next]);

  useEffect(() => {
    more();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!posts.length) {
    return (
      <div className="center">
        {error ? (
          <div>
            <p className="hint">{error}</p>
            <button className="pill small" onClick={more} style={{ marginTop: 16 }}>Try again</button>
          </div>
        ) : next === null ? (
          <div>
            <p className="eyebrow">Delicious</p>
            <p className="hint" style={{ marginTop: 12 }}>The first posts are being made. Check back in a few minutes.</p>
          </div>
        ) : (
          <div className="loader" aria-label="Loading" />
        )}
      </div>
    );
  }

  return (
    <>
      <div className="topbar"><span className="wordmark">Delicious</span></div>
      <Pager items={posts} keyOf={(p) => p.id} onNearEnd={more} render={(p, isCurrent) => <PostPage post={p} active={active && isCurrent} />} />

    </>
  );
}

export function PostPage({ post, active }: { post: Post; active: boolean }) {
  const [soundOn] = useSoundOn();
  const [liked, setLiked] = useLiked();
  const isLiked = liked.includes(post.id);
  const [paused, setPaused] = useState(false);
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number }[]>([]);
  const [voice, setVoice] = useState<"idle" | "loading" | "playing">("idle");
  const [voiceText, setVoiceText] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastTap = useRef(0);
  const tapTimer = useRef<number>();

  // Engagement: a view when the post comes on screen, watch time when it leaves, a completion on each loop.
  useEffect(() => {
    if (!active) return;
    setPaused(false);
    events.add({ post_id: post.id, type: "view" });
    const started = performance.now();
    let completed = false;
    let lastTime = 0;
    const v = videoRef.current;
    const onTime = () => {
      if (!v) return;
      if (!completed && v.currentTime + 0.5 < lastTime) {
        completed = true;
        events.add({ post_id: post.id, type: "complete" });
      }
      lastTime = v.currentTime;
    };
    v?.addEventListener("timeupdate", onTime);
    const stillTimer = !v ? window.setTimeout(() => events.add({ post_id: post.id, type: "complete" }), 6000) : undefined;
    return () => {
      v?.removeEventListener("timeupdate", onTime);
      clearTimeout(stillTimer);
      events.add({ post_id: post.id, type: "watch", value_ms: Math.round(performance.now() - started) });
      audioRef.current?.pause();
      setVoice("idle");
      setVoiceText(null);
    };
  }, [active, post.id]);

  // Play only the post on screen. Sound follows the Settings switch, and the voice line ducks it.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !soundOn || voice === "playing";
    if (active && !paused) {
      v.play().catch(() => {
        v.muted = true; // the browser blocked sound until the first tap
        v.play().catch(() => {});
      });
    } else {
      v.pause();
      if (!active) v.currentTime = 0;
    }
  }, [active, paused, soundOn, voice]);

  useEffect(() => {
    if (!soundOn) {
      audioRef.current?.pause();
      setVoice("idle");
    }
  }, [soundOn]);

  function like(on: boolean) {
    if (on === isLiked) return;
    setLiked(on ? [...liked, post.id] : liked.filter((id) => id !== post.id));
    events.add({ post_id: post.id, type: on ? "like" : "unlike" });
    events.flush(); // likes shape what the feed shows next, so send them right away
  }

  function onTap(e: React.MouseEvent) {
    const now = Date.now();
    if (now - lastTap.current < 280) {
      clearTimeout(tapTimer.current);
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setHearts((h) => [...h, { id: now, x: e.clientX - r.left, y: e.clientY - r.top }]);
      setTimeout(() => setHearts((h) => h.filter((x) => x.id !== now)), 800);
      like(true);
    } else {
      tapTimer.current = window.setTimeout(() => setPaused((p) => !p), 280);
    }
    lastTap.current = now;
  }

  async function share() {
    const url = `${location.origin}${location.pathname}#/`;
    events.add({ post_id: post.id, type: "share" });
    try {
      if (navigator.share) await navigator.share({ title: "Delicious", url });
      else {
        await navigator.clipboard.writeText(url);
        setToast("Link copied");
        setTimeout(() => setToast(null), 1800);
      }
    } catch {
      /* cancelled */
    }
  }

  async function toggleVoice() {
    if (voice === "playing" || voice === "loading") {
      audioRef.current?.pause();
      setVoice("idle");
      return;
    }
    setVoice("loading");
    try {
      const { url, text } = await voiceFor(post.id);
      const a = audioRef.current ?? new Audio();
      audioRef.current = a;
      a.src = url;
      a.onended = () => setVoice("idle");
      await a.play();
      setVoiceText(text);
      setVoice("playing");
    } catch (e) {
      setVoice("idle");
      setToast((e as Error).message || "Voice isn't available right now");
      setTimeout(() => setToast(null), 2200);
    }
  }

  const poster = post.image_url ?? undefined;
  return (
    <div className={paused ? "paused" : ""} style={{ position: "absolute", inset: 0 }} onClick={onTap}>
      {post.video_url ? (
        <video ref={videoRef} className="media" src={post.video_url} poster={poster} loop playsInline muted preload={active ? "auto" : "metadata"} />
      ) : (
        <img className="media still" src={poster} alt="Post" draggable={false} />
      )}
      <div className="shade top" />
      <div className="shade" />
      {paused && (
        <div className="pause-badge"><span className="blur"><Play /></span></div>
      )}
      {hearts.map((h) => (
        <Heart key={h.id} className="heart-pop" style={{ left: h.x, top: h.y }} />
      ))}

      {voiceText && voice === "playing" && <div className="voice-line blur">{voiceText}</div>}

      <div className="rail" onClick={(e) => e.stopPropagation()}>
        <div className="rail-item">
          <button className={`circle blur ${isLiked ? "liked" : ""}`} aria-pressed={isLiked} aria-label={isLiked ? "Unlike" : "Like"} onClick={() => like(!isLiked)}>
            <Heart />
          </button>
          <span>{compact(post.likes + (isLiked ? 1 : 0))}</span>
        </div>
        <div className="rail-item">
          <button className="circle blur" aria-label="Share" onClick={share}><Share /></button>
          <span>Share</span>
        </div>
        {/* The voice button exists only when sound is switched on in Settings. */}
        {soundOn && post.has_voice && (
          <div className="rail-item">
            <button className="circle blur" aria-label={voice === "idle" ? "Play her voice" : "Stop voice"} onClick={toggleVoice}>
              {voice === "loading" ? <span className="loader" style={{ width: 22, height: 22, borderWidth: 2 }} /> : voice === "playing" ? <Stop /> : <Voice />}
            </button>
            <span>Voice</span>
          </div>
        )}
      </div>
      {toast && <div className="toast blur" role="status">{toast}</div>}
    </div>
  );
}
