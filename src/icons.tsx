// Line icons (24px grid, 2px stroke) used across the app.
import type { SVGProps } from "react";

const base = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
type P = SVGProps<SVGSVGElement>;

export const Heart = (p: P) => <svg {...base} {...p}><path d="M12 20.5s-7.5-4.4-9.3-9.2C1.4 7.7 3.6 4 7.3 4c2 0 3.6 1.1 4.7 2.7C13.1 5.1 14.7 4 16.7 4c3.7 0 5.9 3.7 4.6 7.3-1.8 4.8-9.3 9.2-9.3 9.2z" /></svg>;
export const Share = (p: P) => <svg {...base} {...p}><path d="M12 15V3" /><path d="M7.5 7.5 12 3l4.5 4.5" /><path d="M5 12v6.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V12" /></svg>;
export const Voice = (p: P) => <svg {...base} {...p}><path d="M11 5 6.5 9H3v6h3.5L11 19z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></svg>;
export const Stop = (p: P) => <svg {...base} {...p}><rect x="6" y="6" width="12" height="12" rx="2" /></svg>;
export const Play = (p: P) => <svg {...base} {...p}><path d="M7 4.5v15l12-7.5z" fill="currentColor" /></svg>;
export const Close = (p: P) => <svg {...base} {...p}><path d="M6 6l12 12M18 6 6 18" /></svg>;
export const Flame = (p: P) => <svg {...base} {...p}><path d="M12 21c-4 0-7-2.8-7-6.6 0-3.1 2-5.2 3.6-7 .4 1.7 1.3 2.8 2.4 3.3C11 7 12.6 4.4 15 3c-.3 2.6.6 4.3 2 6 1.2 1.4 2 3 2 5.2C19 18 16 21 12 21z" /></svg>;
export const Bookmark = (p: P) => <svg {...base} {...p}><path d="M6 3.5h12v17l-6-4.2-6 4.2z" /></svg>;
export const Gear = (p: P) => <svg {...base} {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>;
export const Link = (p: P) => <svg {...base} {...p}><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" /></svg>;
export const Trash = (p: P) => <svg {...base} {...p}><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" /></svg>;
export const Clipboard = (p: P) => <svg {...base} {...p}><rect x="6" y="4.5" width="12" height="16" rx="2.5" /><path d="M9.5 3h5v3h-5z" /></svg>;
export const Upload = (p: P) => <svg {...base} {...p}><path d="M12 16V4" /><path d="M7 9l5-5 5 5" /><path d="M4 16v3.5h16V16" /></svg>;
export const Sparkle = (p: P) => <svg {...base} {...p}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z" /></svg>;
export const PlayCircle = (p: P) => <svg {...base} {...p}><circle cx="12" cy="12" r="9" /><path d="M10 8.5l5 3.5-5 3.5z" /></svg>;
export const HeartOff = (p: P) => <svg {...base} {...p}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /><path d="M4 4l16 16" /></svg>;
export const Chevron = (p: P) => <svg {...base} {...p}><path d="M9 6l6 6-6 6" /></svg>;
