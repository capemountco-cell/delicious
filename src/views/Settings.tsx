import { clearAll, useBookmarks, useSoundOn } from "../lib/store.ts";

export default function SettingsView() {
  const [soundOn, setSoundOn] = useSoundOn();
  const [list] = useBookmarks();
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
      </div>

      <h2 className="eyebrow">Your data</h2>
      <div className="glass">
        <div className="row">
          <div className="label">
            <b>Saved links and likes</b>
            <small>{list.length} saved on this device.</small>
          </div>
          <button className="pill small danger" disabled={!list.length} onClick={() => confirm("Remove all saved links and likes from this device?") && clearAll()}>Clear</button>
        </div>
      </div>

      <h2 className="eyebrow">About</h2>
      <div className="glass">
        <div className="row"><div className="label"><b>Every post is original</b><small>Characters are fictional adults, made fresh for each post; no two are the same.</small></div></div>
        <a className="row" href="#/admin" style={{ textDecoration: "none" }}><div className="label"><b>Admin</b><small>Uploads, engagement and feed settings.</small></div><span aria-hidden>›</span></a>
      </div>
    </div>
  );
}
