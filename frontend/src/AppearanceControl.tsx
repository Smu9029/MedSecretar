import { Monitor, Moon, Sun } from "./WorkspaceIcons";
import { useEffect, useState } from "react";
import { api } from "./api";
import { applyPreferences } from "./account-utils";

export function AppearanceControl({
  notify,
  lang,
}: {
  notify: (message: string, error?: boolean) => void;
  lang: string;
}) {
  const [choice, setChoice] = useState(
    () => localStorage.getItem("priem-appearance") || "system",
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () =>
      setChoice(document.documentElement.dataset.themeChoice || "system");
    const system = () => {
      if (document.documentElement.dataset.themeChoice === "system")
        document.documentElement.dataset.appearance = media.matches
          ? "night"
          : "ivory";
    };
    document.documentElement.dataset.appOpen = "true";
    // Apply the cached choice while account preferences are loading.
    document.documentElement.dataset.themeChoice = choice;
    document.documentElement.dataset.appearance =
      choice === "system" ? (media.matches ? "night" : "ivory") : choice;
    window.addEventListener("appearance-applied", update);
    media.addEventListener("change", system);
    return () => {
      window.removeEventListener("appearance-applied", update);
      media.removeEventListener("change", system);
      delete document.documentElement.dataset.appOpen;
      delete document.documentElement.dataset.appearance;
    };
  }, []);
  async function select(value: string) {
    if (busy || value === choice) return;
    setBusy(true);
    try {
      const preferences = await api("/preferences");
      const saved = await api("/preferences", "PUT", {
        ...preferences,
        appearance: value,
      });
      applyPreferences(saved);
      window.dispatchEvent(
        new CustomEvent("preferences-updated", { detail: saved }),
      );
    } catch (error: any) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="appearance-switch"
      role="group"
      aria-label={lang === "ru" ? "Цветовая тема" : "Color theme"}
    >
      {(
        [
          [
            "system",
            Monitor,
            lang === "ru" ? "Как на устройстве" : "System theme",
          ],
          ["ivory", Sun, lang === "ru" ? "Светлая тема" : "Light theme"],
          ["night", Moon, lang === "ru" ? "Тёмная тема" : "Dark theme"],
        ] as const
      ).map(([value, Icon, label]) => (
        <button
          type="button"
          key={value}
          title={label}
          aria-label={label}
          aria-pressed={choice === value}
          disabled={busy}
          onClick={() => select(value)}
        >
          <Icon size={16} />
        </button>
      ))}
    </div>
  );
}
