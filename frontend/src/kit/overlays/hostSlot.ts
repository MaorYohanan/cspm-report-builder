import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Hosts (DialogHost, ToastHost) are meant to be mounted once. If two are mounted (e.g. the app root and a gallery page),
 * only the earliest renders, so a request is never shown twice.
 */
const slots = new Map<string, number[]>();
const listeners = new Set<() => void>();
let counter = 0;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

let version = 0;
const notify = () => {
  version++;
  listeners.forEach((l) => l());
};

export function useHostSlot(name: string): boolean {
  const [id] = useState(() => ++counter);
  useEffect(() => {
    slots.set(name, [...(slots.get(name) ?? []), id]);
    notify();
    return () => {
      slots.set(
        name,
        (slots.get(name) ?? []).filter((x) => x !== id),
      );
      notify();
    };
  }, [name, id]);
  useSyncExternalStore(subscribe, () => version);
  return slots.get(name)?.[0] === id;
}
