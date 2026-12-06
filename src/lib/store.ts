// Everything the web app keeps on this device, in localStorage.
import { useEffect, useState } from "react";

const KEYS = {
  sound: "delicious.soundOn",
  device: "delicious.deviceId",
  liked: "delicious.liked",
  bookmarks: "delicious.bookmarks",
  admin: "delicious.adminToken",
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new CustomEvent("delicious-store", { detail: key }));
}

/** A value in localStorage that re-renders every component using it when it changes. */
function useStored<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => read(key, fallback));
  useEffect(() => {
    const onChange = (e: Event) => {
      const k = e instanceof StorageEvent ? e.key : (e as CustomEvent).detail;
      if (k === key) setValue(read(key, fallback));
    };
    window.addEventListener("delicious-store", onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener("delicious-store", onChange);
      window.removeEventListener("storage", onChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [value, (v: T) => write(key, v)];
}

/** Sound is off unless switched on in Settings. */
export const useSoundOn = () => useStored<boolean>(KEYS.sound, false);
export const soundOn = () => read<boolean>(KEYS.sound, false);

export function deviceId(): string {
  let id = read<string | null>(KEYS.device, null);
  if (!id) {
    id = "web-" + crypto.randomUUID();
    write(KEYS.device, id);
  }
  return id;
}

export const useLiked = () => useStored<string[]>(KEYS.liked, []);

export type Video = { url: string; title?: string; poster?: string };
export type Bookmark = { id: string; key: string; source: string; title: string; videos: Video[]; createdAt: string; lastIndex: number };
export const useBookmarks = () => useStored<Bookmark[]>(KEYS.bookmarks, []);
export const bookmarks = () => read<Bookmark[]>(KEYS.bookmarks, []);
export const saveBookmarks = (list: Bookmark[]) => write(KEYS.bookmarks, list);

export const adminToken = () => read<string | null>(KEYS.admin, null);
export const setAdminToken = (t: string | null) => write(KEYS.admin, t);

export function clearAll(): void {
  for (const k of [KEYS.liked, KEYS.bookmarks]) localStorage.removeItem(k);
  window.dispatchEvent(new CustomEvent("delicious-store", { detail: KEYS.bookmarks }));
  window.dispatchEvent(new CustomEvent("delicious-store", { detail: KEYS.liked }));
}
