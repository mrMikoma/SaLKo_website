import { useCallback, useSyncExternalStore } from "react";

// A string in localStorage as external store: null on the server, updated
// across tabs
const listeners = new Set<() => void>();
// Where the value lives when storage can't be used, until the page closes
const memory = new Map<string, string>();

function subscribe(callback: () => void) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

export function useLocalStorage(key: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return memory.get(key) ?? null;
      }
    },
    () => null
  );

  const set = useCallback(
    (next: string | null) => {
      if (next === null) memory.delete(key);
      else memory.set(key, next);
      try {
        if (next === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, next);
      } catch {
        // storage full or blocked: the value in memory lasts until the page closes
      }
      listeners.forEach((listener) => listener());
    },
    [key]
  );

  return [value, set];
}
