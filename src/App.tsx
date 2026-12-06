import { lazy, Suspense, useEffect, useState } from "react";
import { Bookmark, Close, Flame, Gear } from "./icons.tsx";
import FeedView from "./views/Feed.tsx";
import SavedView from "./views/Saved.tsx";
import SettingsView from "./views/Settings.tsx";

const Admin = lazy(() => import("./admin/Admin.tsx"));

type Tab = "feed" | "saved" | "settings";

function useHash(): string {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHash();
  // The admin panel lives at /aaravos and is not linked from the app.
  if (location.pathname.replace(/\/+$/, "") === "/aaravos") {
    return (
      <Suspense fallback={<div className="center"><div className="loader" /></div>}>
        <Admin />
      </Suspense>
    );
  }
  const tab: Tab = hash === "#/saved" ? "saved" : hash === "#/settings" ? "settings" : "feed";
  return (
    <div className="stage">
      {/* The feed stays mounted so it keeps its place when you come back to it. */}
      <div hidden={tab !== "feed"} style={{ position: "absolute", inset: 0 }}>
        <FeedView active={tab === "feed"} />
      </div>
      {tab === "saved" && <SavedView />}
      {tab === "settings" && <SettingsView />}
      {tab === "settings" ? (
        <a className="circle blur header-button" href="#/" aria-label="Close settings"><Close /></a>
      ) : (
        <a className="circle blur header-button" href="#/settings" aria-label="Settings"><Gear /></a>
      )}
      <nav className="tabs blur" aria-label="Sections">
        <a className="tab" href="#/" aria-label="Feed" aria-current={tab === "feed" ? "page" : undefined}><Flame /></a>
        <a className="tab" href="#/saved" aria-label="Saved" aria-current={tab === "saved" ? "page" : undefined}><Bookmark /></a>
      </nav>
    </div>
  );
}
