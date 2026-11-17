import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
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
  const [open, setOpen] = useState(false);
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
        if (firstVisit && !known) setOpen(true);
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
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="speech-dictionary-trigger"
        disabled={disabled || loading}
        onClick={() => {
          setSelected(saved || "general");
          setOpen(true);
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
            className="speech-dictionary-modal"
            onClose={() => {
              if (!saving) setOpen(false);
            }}
          >
            <p className="speech-dictionary-intro">
              {t(
                "Выберите словарь один раз — он сохранится для следующих приёмов. Поменять его можно здесь или в настройках профиля.",
                "Choose once for future visits. Change it here or in your profile settings.",
              )}
            </p>
            <div
              className="speech-dictionary-options"
              role="radiogroup"
              aria-label={t("Словарь распознавания", "Recognition dictionary")}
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
                    disabled={saving}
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
            {error && (
              <p role="alert" className="speech-dictionary-error">
                {error}
              </p>
            )}
            <div className="speech-dictionary-footer">
              <button
                type="button"
                className="button primary"
                disabled={saving || !profiles.length}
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
