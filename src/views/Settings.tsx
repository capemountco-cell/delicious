import { useEffect } from "react";
import { Chevron, Close, HeartOff, PlayCircle, Sparkle, Voice } from "../icons.tsx";
import { clearLikes, useAutoplay, useLiked, useSoundOn } from "../lib/store.ts";

const close = () => (location.hash = "#/");

/** Settings as a dark sheet over the feed: flat rows, a short note under each control, a quiet footer. */
export default function SettingsView() {
  const [soundOn, setSoundOn] = useSoundOn();
  const [autoplay, setAutoplay] = useAutoplay();
  const [liked] = useLiked();

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);

  return (
    <div className="settings-backdrop" onClick={close}>
      <section className="settings-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()}>
        <div className="settings-grabber" aria-hidden="true" />
        <header className="settings-head">
          <h1 id="settings-title">Settings</h1>
          <button className="settings-close" aria-label="Done" onClick={close}><Close /></button>
        </header>

        <h2 className="settings-section">Playback</h2>
        <div className="settings-row">
          <Voice className="settings-icon" aria-hidden="true" />
          <div className="settings-text">
            <b id="sound-label">Sound</b>
            <small>Videos play with sound, and a voice button appears on each post.</small>
          </div>
          <button className="switch" role="switch" aria-checked={soundOn} aria-labelledby="sound-label" onClick={() => setSoundOn(!soundOn)} />
        </div>
        <div className="settings-divider" />
        <div className="settings-row">
          <PlayCircle className="settings-icon" aria-hidden="true" />
          <div className="settings-text">
            <b id="autoplay-label">Autoplay</b>
            <small>Videos start as soon as they're on screen. Off: tap to play.</small>
          </div>
          <button className="switch" role="switch" aria-checked={autoplay} aria-labelledby="autoplay-label" onClick={() => setAutoplay(!autoplay)} />
        </div>
        <p className="settings-tip">Press and hold any post for “Not interested”.</p>

        <h2 className="settings-section">Your likes</h2>
        <button
          className="settings-row settings-danger"
          disabled={!liked.length}
          onClick={() => confirm("Remove all likes from this device? Saved will be empty.") && clearLikes()}
        >
          <HeartOff className="settings-icon" aria-hidden="true" />
          <span className="settings-text">
            <b>Clear likes</b>
            <small>
              {liked.length
                ? `${liked.length} liked on this device. Likes fill Saved and shape what the feed shows next.`
                : "Posts you like fill Saved, and every like, watch and skip shapes what the feed shows next."}
            </small>
          </span>
          <Chevron className="settings-chevron" aria-hidden="true" />
        </button>

        <footer className="settings-foot">
          <Sparkle aria-hidden="true" />
          <p>Every character is an original, fictional adult, made fresh for each post.</p>
          <p className="settings-version">Funimation · Version 1.0</p>
        </footer>
      </section>
    </div>
  );
}
