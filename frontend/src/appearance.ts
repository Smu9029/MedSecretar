let themeTransition: { skipTransition(): void } | undefined;
let transitionCleanup: ReturnType<typeof setTimeout> | undefined;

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
  const root = document.documentElement;
  const update = () => {
    root.dataset.themeChoice = choice;
    root.dataset.appearance = resolved;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", resolved === "night" ? "#242525" : "#ffffff");
    window.dispatchEvent(new Event("appearance-applied"));
  };
  const animate = root.dataset.appearance && root.dataset.appearance !== resolved &&
    root.dataset.reducedMotion !== "true" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!animate) {
    update();
    return;
  }
  themeTransition?.skipTransition();
  const transitions = document as Document & {
    startViewTransition?: (update: () => Promise<void>) => {
      skipTransition(): void;
      finished: Promise<void>;
      ready: Promise<void>;
    };
  };
  if (transitions.startViewTransition) {
    // Capture the whole interface, including React's selected theme/tab, in one frame.
    const current = transitions.startViewTransition(async () => {
      root.classList.add("theme-capturing");
      update();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
    themeTransition = current;
    void current.ready.catch(() => {}).finally(() => {
      if (themeTransition === current) root.classList.remove("theme-capturing");
    });
    void current.finished.catch(() => {}).finally(() => {
      if (themeTransition === current) themeTransition = undefined;
    });
  } else {
    clearTimeout(transitionCleanup);
    root.classList.add("theme-changing");
    void root.offsetWidth;
    update();
    transitionCleanup = setTimeout(() => root.classList.remove("theme-changing"), 360);
  }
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
