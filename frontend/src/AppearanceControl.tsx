import { tr } from "./i18n";
import { Monitor, Moon, Sun } from "./WorkspaceIcons";
import { useEffect, useState } from "react";
import { api } from "./api";
import { applyAppearance } from "./appearance";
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
    const update = () =>
      setChoice(document.documentElement.dataset.themeChoice || "system");
    window.addEventListener("appearance-applied", update);
    return () => window.removeEventListener("appearance-applied", update);
  }, []);
  async function select(value: string) {
    if (busy || value === choice) return;
    setBusy(true);
    const previous = choice;
    applyAppearance(value);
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
      applyAppearance(previous);
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="appearance-switch"
      role="group"
      aria-label={lang === "ru" ? tr("Цветовая тема") : "Color theme"}
    >
      {(
        [
          [
            "system",
            Monitor,
            lang === "ru" ? tr("Как на устройстве") : "System theme",
          ],
          ["ivory", Sun, lang === "ru" ? tr("Светлая тема") : "Light theme"],
          ["night", Moon, lang === "ru" ? tr("Тёмная тема") : "Dark theme"],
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
