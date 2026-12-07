// Everything the web app keeps on this device, in localStorage.
import { useEffect, useState } from "react";

const KEYS = {
  sound: "delicious.soundOn",
  autoplay: "delicious.autoplay",
  device: "delicious.deviceId",
  liked: "delicious.liked",
  admin: "delicious.adminToken",
  homeScreen: "delicious.homeScreenDismissed",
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

/** Videos play by themselves unless switched off in Settings (then tap to play). */
export const useAutoplay = () => useStored<boolean>(KEYS.autoplay, true);

/** Closing the "Add to your Home Screen" banner hides it for good on this device. */
export const useHomeScreenDismissed = () => useStored<boolean>(KEYS.homeScreen, false);

export function deviceId(): string {
  let id = read<string | null>(KEYS.device, null);
  if (!id) {
    id = "web-" + crypto.randomUUID();
    write(KEYS.device, id);
  }
  return id;
}

/** Liked post ids, oldest first. Saved shows them newest first. */
export const useLiked = () => useStored<string[]>(KEYS.liked, []);

export const adminToken = () => read<string | null>(KEYS.admin, null);
export const setAdminToken = (t: string | null) => write(KEYS.admin, t);

export function clearLikes(): void {
  localStorage.removeItem(KEYS.liked);
  window.dispatchEvent(new CustomEvent("delicious-store", { detail: KEYS.liked }));
}
