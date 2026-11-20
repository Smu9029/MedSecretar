import { useSyncExternalStore } from "react";

type VisitButtonMode = "pinned" | "immediate";
const modeKey = "priem-new-visit-mode";
const stateKey = "priem-new-visit-collapsed";
const changed = "visit-button-preferences-updated";
let mode: VisitButtonMode = "pinned";
let collapsed: boolean | undefined;
try {
  if (localStorage.getItem(modeKey) === "immediate") mode = "immediate";
  const saved = localStorage.getItem(stateKey);
  if (saved === "true" || saved === "false") collapsed = saved === "true";
} catch {
  /* In-memory preferences remain available without browser storage. */
}

function subscribe(listener: () => void) {
  const sync = () => {
    try {
      mode =
        localStorage.getItem(modeKey) === "immediate" ? "immediate" : "pinned";
      const saved = localStorage.getItem(stateKey);
      collapsed =
        saved === "true" ? true : saved === "false" ? false : undefined;
    } catch {
      /* Keep the in-memory preference. */
    }
    listener();
  };
  window.addEventListener("storage", sync);
  window.addEventListener(changed, listener);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(changed, listener);
  };
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Keep the in-memory preference. */
  }
  window.dispatchEvent(new Event(changed));
}
export function useVisitButtonMode() {
  return useSyncExternalStore(subscribe, () => mode);
}
export function setVisitButtonMode(value: VisitButtonMode) {
  mode = value;
  save(modeKey, value);
}
export function useVisitButtonCollapsed(initial: boolean) {
  return useSyncExternalStore(subscribe, () => collapsed ?? initial);
}
export function setVisitButtonCollapsed(value: boolean) {
  collapsed = value;
  save(stateKey, String(value));
}

const mouseQuery = "(hover: hover) and (pointer: fine)";
function subscribeMouse(listener: () => void) {
  const media = matchMedia(mouseQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
export function useMouseNavigation() {
  return useSyncExternalStore(
    subscribeMouse,
    () => matchMedia(mouseQuery).matches,
  );
}
