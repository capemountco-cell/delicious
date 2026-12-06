import { clearLikes, useAutoplay, useLiked, useSoundOn } from "../lib/store.ts";

export default function SettingsView() {
  const [soundOn, setSoundOn] = useSoundOn();
  const [autoplay, setAutoplay] = useAutoplay();
  const [liked] = useLiked();
  return (
    <div className="screen">
      <p className="eyebrow">Delicious</p>
      <h1>Settings</h1>

      <div className="glass">
        <div className="row">
          <div className="label">
            <b id="sound-label">Sound</b>
            <small>Off by default. When on, videos play with sound and a voice button appears on each post.</small>
          </div>
          <button className="switch" role="switch" aria-checked={soundOn} aria-labelledby="sound-label" onClick={() => setSoundOn(!soundOn)} />
        </div>
        <div className="row">
          <div className="label">
            <b id="autoplay-label">Autoplay</b>
            <small>On by default. When off, videos wait for a tap to play.</small>
          </div>
          <button className="switch" role="switch" aria-checked={autoplay} aria-labelledby="autoplay-label" onClick={() => setAutoplay(!autoplay)} />
        </div>
      </div>

      <h2 className="eyebrow">Your data</h2>
      <div className="glass">
        <div className="row">
          <div className="label">
            <b>Likes</b>
            <small>{liked.length} liked on this device. Your likes fill Saved. Likes, what you watch and what you skip shape the feed.</small>
          </div>
          <button className="pill small danger" disabled={!liked.length} onClick={() => confirm("Remove all likes from this device? Saved will be empty.") && clearLikes()}>Clear</button>
        </div>
      </div>

      <h2 className="eyebrow">About</h2>
      <div className="glass">
        <div className="row"><div className="label"><b>Every post is original</b><small>Characters are fictional adults, made fresh for each post; no two are the same.</small></div></div>
      </div>
    </div>
  );
}
