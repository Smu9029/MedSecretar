import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Encounter } from "./domain";
import type { AsrEdit, SavedAsrResult } from "./medical";
import { Button } from "./ui";
import { useLanguage } from "./i18n";
import {
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Loader2,
} from "./WorkspaceIcons";

type Props = {
  encounter: Encounter;
  profile: string;
  onProfile: (profile: string) => void;
  disabled: boolean;
  onUpdate: (encounter: Encounter) => void;
  onDirty: (dirty: boolean) => void;
  onApplying: (applying: boolean) => void;
};

export default function SpeechReview({
  encounter,
  profile,
  onProfile,
  disabled,
  onUpdate,
  onDirty,
  onApplying,
}: Props) {
  const { lang } = useLanguage();
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const [profiles, setProfiles] = useState<{ id: string; title: string }[]>([]);
  const [saved, setSaved] = useState<SavedAsrResult | null>(null);
  const [edits, setEdits] = useState<Record<string, AsrEdit>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const details = useRef<HTMLDetailsElement>(null);
  const [error, setError] = useState("");
  const path = `/encounters/${encounter.id}/asr`;
  const loadedPath = useRef(path);
  useEffect(() => {
    let active = true;
    api<typeof profiles>("/asr/profiles")
      .then((entries) => {
        if (active) setProfiles(entries);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    if (loadedPath.current !== path) {
      setSaved(null);
      loadedPath.current = path;
    }
    setLoading(true);
    setEdits({});
    setError("");
    api<SavedAsrResult | null>(path + "/latest")
      .then((entry) => {
        if (active) {
          setSaved(entry);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setLoading(false);
          setSaved(null);
          setError(
            t(
              "Не удалось загрузить исходную расшифровку",
              "Could not load original transcript",
            ),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [path, encounter.input_version]);
  useEffect(() => {
    onDirty(Object.keys(edits).length > 0 || busy);
  }, [edits, busy, onDirty]);
  const editable = saved && !saved.stale && saved.status === "unreviewed";
  const invalidEdits = Object.values(edits).some(
    (edit) => !edit.new.trim() || !edit.reason.trim(),
  );
  const uncertain =
    saved?.segments.reduce(
      (sum, segment) => sum + segment.clarifications.length,
      0,
    ) ?? 0;
  async function confirm() {
    if (!saved || !editable || busy || disabled || loading || invalidEdits)
      return;
    setBusy(true);
    onApplying(true);
    setError("");
    try {
      const updated = await api<Encounter>(
        `${path}/${saved.request_id}/review`,
        "PUT",
        {
          input_version: saved.input_version,
          edits: Object.values(edits),
          mode: "append",
          confirmed: true,
        },
      );
      setEdits({});
      onUpdate(updated);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      onApplying(false);
    }
  }
  const titles: Record<string, string> = {
    standard: "Standard",
    general: "General",
    cardiology: "Cardiology",
    pulmonology: "Pulmonology",
    endocrinology: "Endocrinology",
  };
  return (
    <section
      className="speech-review"
      aria-label={t("Проверка распознанной записи", "Recording review")}
      aria-busy={busy || loading}
    >
      {saved && (
        <div
          className="speech-review-header"
          data-state={saved.stale ? "stale" : saved.status}
        >
          <span className="speech-review-icon" aria-hidden="true">
            {saved.status === "confirmed" && !saved.stale ? (
              <CheckCircle2 size={21} />
            ) : (
              <ClipboardCheck size={21} />
            )}
          </span>
          <div className="speech-review-copy">
            <span className="speech-review-title">
              {saved.stale
                ? t(
                    "В разговоре есть новые правки",
                    "The conversation has changed",
                  )
                : saved.status === "confirmed"
                  ? t("Последняя запись проверена", "Latest recording reviewed")
                  : t("Проверка последней записи", "Review latest recording")}
            </span>
            <span className="speech-review-description">
              {saved.stale
                ? t(
                    "Исходник сохранён для сравнения",
                    "Original kept for comparison",
                  )
                : saved.status === "confirmed"
                  ? t(
                      "Исходный текст и правки сохранены",
                      "Original text and corrections saved",
                    )
                  : uncertain
                    ? t(
                        `Слов для уточнения: ${uncertain}`,
                        `Words to check: ${uncertain}`,
                      )
                    : t(
                        "Сверьте текст перед подтверждением",
                        "Check the transcript before confirming",
                      )}
            </span>
          </div>
          {saved.stale ? (
            <button
              type="button"
              className="speech-review-confirm speech-review-compare"
              onClick={() => {
                if (details.current) {
                  details.current.open = true;
                  details.current
                    .querySelector("summary")
                    ?.focus({ preventScroll: true });
                }
              }}
            >
              {t("Сверить запись", "Compare recording")}
            </button>
          ) : saved.status === "confirmed" ? (
            <span className="speech-review-verified" role="status">
              <Check size={16} />
              {t("Проверено", "Reviewed")}
            </span>
          ) : (
            <button
              type="button"
              className="speech-review-confirm"
              disabled={disabled || busy || loading || invalidEdits}
              onClick={() => void confirm()}
            >
              {busy || loading ? (
                <Loader2 size={16} className="spin" />
              ) : (
                <Check size={17} />
              )}
              <span>
                {busy
                  ? t("Сохраняем…", "Saving…")
                  : t("Подтвердить проверку", "Confirm review")}
              </span>
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="speech-review-error" role="alert">
          {error}
        </p>
      )}
      <details ref={details} className="speech-review-details">
        <summary>
          <span>{t("Исходник и словарь", "Original and vocabulary")}</span>
          <ChevronRight size={16} className="speech-review-chevron" />
        </summary>
        <div className="speech-review-body">
          {profiles.length > 0 && (
            <label className="speech-profile">
              <span>
                {t(
                  "Словарь для следующей записи",
                  "Vocabulary for next recording",
                )}
              </span>
              <select
                value={profile}
                onChange={(e) => onProfile(e.target.value)}
                disabled={disabled || busy || loading}
              >
                {profiles.map((item) => (
                  <option key={item.id} value={item.id}>
                    {lang === "ru" ? item.title : titles[item.id] || item.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {saved && (
            <>
              <p className="hint">
                {saved.stale
                  ? t(
                      "Разговор изменён после этой записи. Исходный текст сохранён для сравнения.",
                      "The conversation changed after this recording. The original is kept for comparison.",
                    )
                  : t(
                      "Запись уже добавлена к разговору. Здесь можно сверить исходные реплики и сохранить правки с пояснением.",
                      "The recording is already added. Review the original statements and save corrections with a reason.",
                    )}
              </p>
              <div className="speech-source-list">
                {saved.segments.map((segment, index) => {
                  const edit = edits[segment.segment_id];
                  return (
                    <div
                      className="speech-source"
                      key={segment.segment_id}
                      id={`asr-source-${segment.segment_id}`}
                    >
                      <div className="speech-source-heading">
                        <span>
                          {segment.speaker} · {t("Реплика", "Statement")}{" "}
                          {index + 1}
                        </span>
                        <time>
                          {Math.floor(segment.start_ms / 60000)}:
                          {String(
                            Math.floor(segment.start_ms / 1000) % 60,
                          ).padStart(2, "0")}
                        </time>
                      </div>
                      <p className="speech-source-raw">{segment.raw_text}</p>
                      {!!segment.normalizations?.length && (
                        <p className="speech-clarification">
                          {t("Исправлено по словарю", "Dictionary corrections")}:{" "}
                          {segment.normalizations
                            .map((item) => `«${item.old}» → «${item.new}»`)
                            .join(", ")}
                        </p>
                      )}
                      {segment.clarifications.length > 0 && (
                        <p className="speech-clarification">
                          {t("Уточнить по записи", "Check against recording")} ·{" "}
                          {segment.clarifications
                            .map((item) => `«${item.quote}»`)
                            .join(", ")}
                        </p>
                      )}
                      {editable && (
                        <label>
                          <span>{t("Текст реплики", "Statement text")}</span>
                          <textarea
                            rows={2}
                            maxLength={20000}
                            value={edit?.new ?? segment.normalized_text}
                            disabled={disabled || busy || loading}
                            onChange={(event) => {
                              const value = event.target.value;
                              setEdits((previous) => {
                                const next = { ...previous };
                                if (value === segment.normalized_text)
                                  delete next[segment.segment_id];
                                else
                                  next[segment.segment_id] = {
                                    segment_id: segment.segment_id,
                                    new: value,
                                    reason:
                                      next[segment.segment_id]?.reason ?? "",
                                  };
                                return next;
                              });
                            }}
                          />
                        </label>
                      )}
                      {editable && edit && (
                        <label>
                          <span>
                            {t(
                              "Основание исправления",
                              "Reason for correction",
                            )}
                          </span>
                          <input
                            maxLength={300}
                            value={edit.reason}
                            disabled={disabled || busy || loading}
                            onChange={(event) =>
                              setEdits((previous) => ({
                                ...previous,
                                [segment.segment_id]: {
                                  ...edit,
                                  reason: event.target.value,
                                },
                              }))
                            }
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
              {saved.corrections.length > 0 && (
                <div className="speech-corrections">
                  {saved.corrections.map((edit) => (
                    <p key={edit.segment_id}>
                      {t("Правка врача", "Doctor correction")} · «{edit.new}» ·{" "}
                      {edit.reason}
                    </p>
                  ))}
                </div>
              )}
              {editable && Object.keys(edits).length > 0 && (
                <div className="speech-review-actions">
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setEdits({})}
                  >
                    {t("Сбросить правки", "Reset changes")}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </details>
    </section>
  );
}
