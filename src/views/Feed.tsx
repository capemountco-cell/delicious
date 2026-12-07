import { useCallback, useEffect, useRef, useState } from "react";
import { extendFeed, rerankUpcoming } from "../../server/delicious-app/recommend.ts";
import { loadFeed, postsByID, voiceFor, type Post } from "../lib/api.ts";
import { isLocked, onAccess, setAccess, useAccess } from "../lib/access.ts";
import { compact } from "../lib/links.ts";
import { deviceId, useAutoplay, useLiked, useSoundOn } from "../lib/store.ts";
import { onTaste, recentTraits, session, track } from "../lib/taste.ts";
import { Heart, Play, Share, Stop, Voice } from "../icons.tsx";
import { HomeScreenBanner } from "./HomeScreenBanner.tsx";
import { Pager } from "./Pager.tsx";
import { Paywall } from "./Paywall.tsx";

/** Re-orders the posts after the one on screen with what this session has shown so far. */
function curate(list: Post[], current: number): Post[] {
  const head = list.slice(0, current + 1);
  const rest = list.slice(current + 1).map((p) => ({ ...p, recipe: p.traits ?? null, at: p.created_at }));
  return [...head, ...rerankUpcoming(rest, session, recentTraits, deviceId(), current + 1)];
}

/** The main feed, ranked for this viewer and re-ranked after every swipe. */
export default function FeedView({ active }: { active: boolean }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [next, setNext] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const loading = useRef(false);
  const list = useRef<Post[]>([]);
  const retry = useRef<number>();
  const index = useRef(0);
  const go = useRef<((step: number) => void) | null>(null);
  const [swipes, setSwipes] = useState(0);

  const more = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const page = await loadFeed(list.current.map((p) => p.id));
      setAccess(page.access);
      // New candidates (or, once everything's been seen, earlier posts coming round again) join
      // the queue and are curated with everything else not yet on screen.
      const grown = extendFeed(list.current, page.posts);
      const added = grown.length > list.current.length;
      list.current = curate(grown, index.current);
      setPosts(list.current);
      setNext(page.next_before);
      setError(null);
      // Nothing to add right now (only posts just seen): try again shortly, the spinner stays.
      if (!added && page.next_before) {
        clearTimeout(retry.current);
        retry.current = window.setTimeout(() => more(), 15_000);
      }
    } catch (e) {
      setError(String((e as Error).message));
      clearTimeout(retry.current);
      retry.current = window.setTimeout(() => more(), 15_000);
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    more();
    return () => clearTimeout(retry.current);
  }, [more]);

  // Every signal re-ranks what's coming at once; a strong one (like, voice, not interested) also
  // fetches fresh candidates the server picked with it.
  useEffect(
    () =>
      onTaste((strong) => {
        list.current = curate(list.current, index.current);
        setPosts(list.current);
        if (strong) more();
      }),
    [more],
  );

  // Just subscribed: the posts already loaded came without their videos, so fetch them again.
  useEffect(
    () =>
      onAccess(async (a) => {
        if (isLocked(a)) return;
        const ids = [...new Set(list.current.map((p) => p.id))];
        const { posts: fresh } = await postsByID(ids).catch(() => ({ posts: [] as Post[] }));
        const byID = new Map(fresh.map((p) => [p.id, p]));
        list.current = list.current.map((p) => {
          const f = byID.get(p.id);
          return f ? { ...p, kind: f.kind, video_url: f.video_url } : p;
        });
        setPosts(list.current);
      }),
    [],
  );

  const onIndex = useCallback(
    (i: number) => {
      index.current = i;
      setSwipes((n) => Math.max(n, i));
      if (posts.length - i <= 5 && next !== null) more();
    },
    [posts.length, next, more],
  );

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
      <div className="topbar"><span className="wordmark">Funimation</span></div>
      <Pager
        items={posts}
        keyOf={(p) => p.key ?? p.id}
        footer={<div className="center"><div className="loader" aria-label="Loading more" /></div>}
        onIndex={onIndex}
        goRef={go}
        render={(p, isCurrent) => <PostPage post={p} active={active && isCurrent} onNotInterested={() => go.current?.(1)} />}
      />
      {active && swipes >= 3 && <HomeScreenBanner />}
    </>
  );
}

export function PostPage({ post, active, onNotInterested }: { post: Post; active: boolean; onNotInterested?: () => void }) {
  const [soundOn] = useSoundOn();
  const [autoplay] = useAutoplay();
  const [liked, setLiked] = useLiked();
  const isLiked = liked.includes(post.id);
  const [paused, setPaused] = useState(false);
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number }[]>([]);
  const [voice, setVoice] = useState<"idle" | "loading" | "playing">("idle");
  const [voiceText, setVoiceText] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [paywall, setPaywall] = useState(false);
  const access = useAccess();
  const locked = !post.video_url && isLocked(access);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastTap = useRef(0);
  const tapTimer = useRef<number>();
  const pressTimer = useRef<number>();
  const pressed = useRef(false);

  function flash(text: string, ms = 1800) {
    setToast(text);
    setTimeout(() => setToast(null), ms);
  }

  // Passive engagement: a view when the post comes on screen; when it leaves, how long it was
  // watched against its length (under 3 s counts against it); a completion on every loop.
  useEffect(() => {
    if (!active) return;
    setPaused(!autoplay);
    track(post, { type: "view" });
    const started = performance.now();
    let loops = 0;
    let lastTime = 0;
    const v = videoRef.current;
    const duration = () => (v && Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration * 1000) : 6000);
    const onTime = () => {
      if (!v) return;
      if (v.currentTime + 0.5 < lastTime && loops < 5) {
        loops++;
        track(post, { type: "complete", duration_ms: duration() });
      }
      lastTime = v.currentTime;
    };
    v?.addEventListener("timeupdate", onTime);
    const stillTimer = !v ? window.setTimeout(() => track(post, { type: "complete", duration_ms: 6000 }), 6000) : undefined;
    return () => {
      v?.removeEventListener("timeupdate", onTime);
      clearTimeout(stillTimer);
      track(post, { type: "watch", value_ms: Math.round(performance.now() - started), duration_ms: duration() });
      audioRef.current?.pause();
      setVoice("idle");
      setVoiceText(null);
      setMenu(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, post.id]);

  // Play only the post on screen (unless autoplay is off: then tap to play). Sound follows Settings.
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
    track(post, { type: on ? "like" : "unlike" });
  }

  function onTap(e: React.MouseEvent) {
    if (pressed.current) {
      pressed.current = false;
      return; // the end of a long press, not a tap
    }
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

  // Long press (or right-click) opens "Not interested".
  function pressStart() {
    clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      pressed.current = true;
      setMenu(true);
    }, 550);
  }
  const pressEnd = () => clearTimeout(pressTimer.current);

  function notInterested() {
    setMenu(false);
    track(post, { type: "not_interested" });
    flash("Got it. You'll see less like this.");
    onNotInterested?.();
  }

  async function share() {
    const url = `${location.origin}${location.pathname}#/`;
    track(post, { type: "share" });
    try {
      if (navigator.share) await navigator.share({ title: "Delicious", url });
      else {
        await navigator.clipboard.writeText(url);
        flash("Link copied");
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
      track(post, { type: "audio" }, { localOnly: true }); // the server logs voice plays itself
      const a = audioRef.current ?? new Audio();
      audioRef.current = a;
      a.src = url;
      a.onended = () => setVoice("idle");
      await a.play();
      setVoiceText(text);
      setVoice("playing");
    } catch (e) {
      setVoice("idle");
      flash((e as Error).message || "Voice isn't available right now", 2200);
    }
  }

  const poster = post.image_url ?? undefined;
  return (
    <div
      className={paused ? "paused" : ""}
      style={{ position: "absolute", inset: 0 }}
      onClick={onTap}
      onPointerDown={pressStart}
      onPointerUp={pressEnd}
      onPointerLeave={pressEnd}
      onPointerCancel={pressEnd}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu(true);
      }}
    >
      {post.video_url ? (
        <video ref={videoRef} className="media" src={post.video_url} poster={poster} loop playsInline muted preload={active ? "auto" : "metadata"} />
      ) : (
        <img className="media still" src={poster} alt="Post" draggable={false} />
      )}
      <div className="shade top" />
      <div className="shade" />
      {paused && !locked && (
        <div className="pause-badge"><span className="blur"><Play /></span></div>
      )}
      {locked && (
        <button
          className="locked-play blur"
          aria-label="Play video"
          onClick={(e) => { e.stopPropagation(); setPaywall(true); }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Play />
        </button>
      )}
      {hearts.map((h) => (
        <Heart key={h.id} className="heart-pop" style={{ left: h.x, top: h.y }} />
      ))}

      {voiceText && voice === "playing" && <div className="voice-line blur">{voiceText}</div>}

      <div className="rail" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <div className="rail-item">
          <button className={`circle blur ${isLiked ? "liked" : ""}`} aria-pressed={isLiked} aria-label={isLiked ? "Unlike" : "Like"} onClick={() => like(!isLiked)}>
            <Heart />
          </button>
          <span>{compact(post.likes + (isLiked ? 1 : 0))}</span>
        </div>
        <div className="rail-item">
          <button className="circle blur" aria-label="Share" onClick={share}><Share /></button>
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

      {menu && (
        <div className="sheet-backdrop" onClick={(e) => { e.stopPropagation(); setMenu(false); }} onPointerDown={(e) => e.stopPropagation()}>
          <div className="sheet glass" role="dialog" aria-label="Post options" onClick={(e) => e.stopPropagation()}>
            <button className="pill" onClick={notInterested}>Not interested</button>
            <button className="pill ghost" onClick={() => setMenu(false)}>Cancel</button>
          </div>
        </div>
      )}
      {toast && <div className="toast blur" role="status">{toast}</div>}
      {paywall && <Paywall onClose={() => setPaywall(false)} />}
    </div>
  );
}
