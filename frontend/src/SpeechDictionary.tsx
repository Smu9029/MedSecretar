import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { api, medicalApi } from "./api";
import { Modal } from "./ui";
import { BookOpen, Check, ChevronRight } from "./WorkspaceIcons";

type Profile = { id: string; title: string };
const descriptions: Record<string, [string, string]> = {
  standard: [
    "Свободная речь без медицинских подсказок",
    "Natural speech without medical hints",
  ],
  general: [
    "Общие медицинские термины и обследования",
    "General medical terms and examinations",
  ],
  cardiology: [
    "Сердечный ритм, исследования и препараты",
    "Heart rhythm, examinations and medication",
  ],
  pulmonology: [
    "Дыхание, исследования и препараты",
    "Respiratory terms, examinations and medication",
  ],
  endocrinology: [
    "Гормоны, обмен веществ и препараты",
    "Hormones, metabolism and medication",
  ],
};
const titles: Record<string, string> = {
  standard: "Without dictionary",
  general: "General medicine",
  cardiology: "Cardiology",
  pulmonology: "Pulmonology",
  endocrinology: "Endocrinology",
};

export default function SpeechDictionary({
  lang = "ru",
  firstVisit = false,
  disabled = false,
  onProfile,
  onReady,
}: {
  lang?: string;
  firstVisit?: boolean;
  disabled?: boolean;
  onProfile?: (id: string) => void;
  onReady?: (ready: boolean) => void;
}) {
  const en = lang !== "ru";
  const t = (ru: string, english: string) => (en ? english : ru);
  const [diarization, setDiarization] = useState<boolean | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selected, setSelected] = useState("general");
  const [saved, setSaved] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<"closed" | "open" | "closing">("closed");
  const open = dialog !== "closed";
  const closing = dialog === "closing";
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    onReady?.(false);
    Promise.all([
      api<Profile[]>("/asr/profiles"),
      api<{ profile_id: string | null }>("/asr/preference"),
      medicalApi<{ diarization: boolean }>("/features").catch(() => null),
    ])
      .then(([list, preference, features]) => {
        if (!active) return;
        setProfiles(list);
        setDiarization(features?.diarization ?? null);
        const known = list.some((p) => p.id === preference.profile_id)
          ? preference.profile_id
          : null;
        setSaved(known);
        setSelected(known || "general");
        onProfile?.(known || "standard");
        if (firstVisit && !known) setDialog("open");
        setError("");
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          onReady?.(true);
        }
      });
    return () => {
      active = false;
    };
  }, [reload]);
  const title = (id: string) =>
    en
      ? titles[id] || id
      : id === "standard"
        ? "Без словаря"
        : profiles.find((p) => p.id === id)?.title || id;
  async function save() {
    setSaving(true);
    setError("");
    try {
      await api("/asr/preference", "PUT", { profile_id: selected });
      setSaved(selected);
      onProfile?.(selected);
      setDialog("closing");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  // Reduced motion and interrupted animations can suppress animationend.
  useEffect(() => {
    if (!closing) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.reducedMotion === "true";
    const timer = window.setTimeout(() => setDialog("closed"), reduced ? 0 : 240);
    return () => window.clearTimeout(timer);
  }, [closing]);
  function dismiss() {
    if (dialog === "open" && !saving) setDialog("closing");
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="speech-dictionary-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled || loading}
        onClick={() => {
          setSelected(saved || "general");
          setDialog("open");
        }}
      >
        <BookOpen size={18} />
        <span>
          {loading
            ? t("Загружаем словарь…", "Loading dictionary…")
            : t("Словарь: ", "Dictionary: ") + title(saved || "standard")}
        </span>
        <ChevronRight size={16} />
      </button>
      {error && !open && (
        <p className="speech-dictionary-error" role="alert">
          {error}{" "}
          <button type="button" onClick={() => setReload((n) => n + 1)}>
            {t("Повторить", "Retry")}
          </button>
        </p>
      )}
      {open &&
        createPortal(
          <Modal
            title={t("Какой у вас приём?", "Choose your dictionary")}
            backLabel={t("Назад", "Back")}
            className={
              "speech-dictionary-modal" + (closing ? " is-closing" : "")
            }
            dismissDisabled={saving || closing}
            onClose={dismiss}
            onAnimationEnd={(event) => {
              if (
                event.target !== event.currentTarget ||
                event.animationName !== "speech-dictionary-exit"
              )
                return;
              event.currentTarget.close();
              trigger.current?.focus({ preventScroll: true });
              setDialog("closed");
            }}
          >
            <div className="speech-dictionary-scroll">
              <p className="speech-dictionary-intro">
                {t(
                  "Выберите словарь один раз — он сохранится для следующих приёмов. Поменять его можно здесь или в настройках профиля.",
                  "Choose once for future visits. Change it here or in your profile settings.",
                )}
              </p>
              <div
                className="speech-dictionary-options"
                role="radiogroup"
                aria-label={t(
                  "Словарь распознавания",
                  "Recognition dictionary",
                )}
              >
                {profiles.map((p) => (
                  <label
                    key={p.id}
                    className={
                      "speech-dictionary-option" +
                      (selected === p.id ? " selected" : "")
                    }
                  >
                    <input
                      type="radio"
                      name="speech-dictionary"
                      value={p.id}
                      checked={selected === p.id}
                      disabled={saving || closing}
                      onChange={() => setSelected(p.id)}
                    />
                    <span>
                      <strong>{title(p.id)}</strong>
                      <small>{descriptions[p.id]?.[en ? 1 : 0]}</small>
                    </span>
                    <Check size={18} aria-hidden="true" />
                  </label>
                ))}
              </div>
              {diarization === false && (
                <p className="speech-dictionary-note">
                  {t(
                    "Автоматическое разделение голосов пока не подключено на сервере. Распознавание речи и словари доступны.",
                    "Automatic voice separation is not configured on this server. Transcription and dictionaries are available.",
                  )}
                </p>
              )}
              <p className="speech-dictionary-note">
                {t(
                  "Словарь помогает распознавать медицинские термины. Если подсказки мешают, выберите «Без словаря».",
                  "Hints help recognize medical terminology. Choose no dictionary if hints interfere.",
                )}
              </p>
            </div>
            <div className="speech-dictionary-footer">
              {error && (
                <p role="alert" className="speech-dictionary-error">
                  {error}
                </p>
              )}
              <button
                type="button"
                className="button primary"
                disabled={saving || closing || !profiles.length}
                onClick={save}
              >
                {saving
                  ? t("Сохраняем…", "Saving…")
                  : t("Использовать словарь", "Use dictionary")}
                <Check size={17} />
              </button>
            </div>
          </Modal>,
          document.querySelector(".app-shell") ?? document.body,
        )}
    </>
  );
}
