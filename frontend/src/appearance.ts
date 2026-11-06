export function appearanceChoice(value: unknown): "system" | "ivory" | "night" {
  return value === "ivory" || value === "night" ? value : "system";
}

export function resolvedAppearance(value: unknown, dark: boolean) {
  const choice = appearanceChoice(value);
  return choice === "system" ? (dark ? "night" : "ivory") : choice;
}

export function applyAppearance(value: unknown, persist = true) {
  const choice = appearanceChoice(value);
  const resolved = resolvedAppearance(
    choice,
    matchMedia("(prefers-color-scheme: dark)").matches,
  );
  if (persist) {
    try {
      localStorage.setItem("priem-appearance", choice);
    } catch {
      /* Private storage can be unavailable. */
    }
  }
  document.documentElement.dataset.themeChoice = choice;
  document.documentElement.dataset.appearance = resolved;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", resolved === "night" ? "#242525" : "#ffffff");
  window.dispatchEvent(new Event("appearance-applied"));
}

export function initializeAppearance() {
  let cached: string | null = null;
  try {
    cached = localStorage.getItem("priem-appearance");
  } catch {
    /* Use the device preference. */
  }
  applyAppearance(cached, false);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (document.documentElement.dataset.themeChoice === "system")
      applyAppearance("system", false);
  });
  window.addEventListener("storage", (event) => {
    if (event.key === "priem-appearance")
      applyAppearance(event.newValue, false);
  });
}
