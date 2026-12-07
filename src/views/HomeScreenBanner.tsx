import { useHomeScreenDismissed } from "../lib/store.ts";

/** Safari on iPhone or iPad, and not already opened from the Home Screen. */
function canAddToHomeScreen(): boolean {
  const ua = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia("(display-mode: standalone)").matches;
  return iOS && safari && !standalone;
}

/**
 * After the third swipe: how to add Funimation to the Home Screen, pointing at Safari's Share
 * button. Closing it hides it for good on this device. `?homescreen` shows it anywhere, for review.
 */
export function HomeScreenBanner() {
  const [dismissed, setDismissed] = useHomeScreenDismissed();
  const forced = new URLSearchParams(location.search).has("homescreen");
  if (!forced && (dismissed || !canAddToHomeScreen())) return null;
  return (
    <section className="a2hs" aria-label="Add Funimation to your Home Screen">
      <button className="a2hs-close" aria-label="Close" onClick={() => setDismissed(true)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
      <h2>Add to your Home Screen</h2>
      <ol>
        <li>
          <span className="a2hs-step">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#0a84ff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="M8 7l4-4 4 4" /><path d="M6 11v8a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-8" /></svg>
          </span>
          <span>Tap Share</span>
        </li>
        <li aria-hidden="true" className="a2hs-chevron">
          <svg width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4l6 6-6 6" /></svg>
        </li>
        <li>
          <span className="a2hs-step">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M12 8v8M8 12h8" /></svg>
          </span>
          <span>Add to<br />Home Screen</span>
        </li>
        <li aria-hidden="true" className="a2hs-chevron">
          <svg width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4l6 6-6 6" /></svg>
        </li>
        <li>
          <span className="a2hs-step"><img src="./icon.png" alt="" width="36" height="36" /></span>
          <span>Add<br /><strong>Funimation</strong></span>
        </li>
      </ol>
    </section>
  );
}
