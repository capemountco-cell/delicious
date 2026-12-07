import { useEffect, useState } from "react";
import type { Access } from "./api.ts";

// The paywall state for this device, as the server last reported it (with every feed page).
let current: Access = { paywall: false, subscribed: false, expires_at: null, price: 0.99, currency: "USDC" };
const listeners = new Set<(a: Access) => void>();

export function setAccess(a: Access | undefined): void {
  if (!a || JSON.stringify(a) === JSON.stringify(current)) return;
  current = a;
  for (const l of listeners) l(a);
}

export const getAccess = () => current;

export function onAccess(l: (a: Access) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useAccess(): Access {
  const [a, setA] = useState(current);
  useEffect(() => onAccess(setA), []);
  return a;
}

/** Stills show a play button that opens the paywall when it's on and this device hasn't paid. */
export const isLocked = (a: Access) => a.paywall && !a.subscribed;
