import { useEffect, useState } from "react";
import { Activity, Plus, Trash2 } from "./WorkspaceIcons";
import { api, medicalApi, ApiError } from "./api";
import AudioInput from "./AudioInput";
import AutoGrowTextarea from "./AutoGrowTextarea";
import SpeakerRolesPanel from "./SpeakerRolesPanel";
import {
  transcriptSpeakers,
  type RoleAnalysis,
  type SpeakerRoles,
} from "./speakers";
import {
  medicalFields,
  type Draft,
  type MedicalField,
  type MedicalRecord,
  type MedicalLink,
  type Features,
} from "./medical";
import type { Encounter } from "./domain";
import { Button } from "./ui";
import "./medical.css";

type Props = {
  encounter: Encounter;
  workspaceDirty: boolean;
  onUpdate: (encounter: Encounter) => void;
  onDirty: (dirty: boolean) => void;
  onApplyingAudio: (applying: boolean) => void;
};
export default function MedicalAnalysis({
  encounter,
  workspaceDirty,
  onUpdate,
  onDirty,
  onApplyingAudio,
}: Props) {
  const [link, setLink] = useState<MedicalLink | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [roles, setRoles] = useState<SpeakerRoles>({});
  const [features, setFeatures] = useState<Features | null>(null);
  const [dirty, setDirty] = useState(false);
  const [audioDirty, setAudioDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [roleWarning, setRoleWarning] = useState("");
  const [status, setStatus] = useState("");
  const record = link?.record;
  const locked = record?.status === "confirmed" || Boolean(link?.stale);
  useEffect(() => {
    onDirty(dirty || audioDirty || Boolean(busy));
  }, [dirty, audioDirty, busy, onDirty]);
  function accept(next: MedicalLink) {
    setLink(next);
    setDraft(next.record?.draft || null);
    setRoles(next.record?.speaker_roles || {});
    setDirty(false);
    setConflict(false);
  }
  useEffect(() => {
    let active = true;
    api<MedicalLink>(`/encounters/${encounter.id}/medical`)
      .then((next) => {
        if (active) accept(next);
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    medicalApi<Features>("/features")
      .then((next) => {
        if (active) setFeatures(next);
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    return () => {
      active = false;
    };
  }, [encounter.id, encounter.input_version]);
  async function run(key: string, operation: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    setError("");
    setStatus("");
    try {
      await operation();
    } catch (error) {
      setError((error as Error).message);
      if (error instanceof ApiError && error.status === 409) setConflict(true);
    } finally {
      setBusy("");
    }
  }
  async function reload() {
    accept(await api<MedicalLink>(`/encounters/${encounter.id}/medical`));
  }
  async function save(): Promise<MedicalRecord> {
    if (!record || !draft) throw new Error("Сначала выполните разбор");
    const saved = await medicalApi<MedicalRecord>(
      `/encounters/${record.id}/draft`,
      "PUT",
      { expected_version: record.version, draft, speaker_roles: roles },
    );
    accept({ ...link!, record: saved });
    return saved;
  }
  function change(field: MedicalField, index: number, value: string) {
    setDraft(
      (current) =>
        current && {
          ...current,
          [field]: current[field].map((fact, position) =>
            position === index ? { ...fact, value, edited: true } : fact,
          ),
        },
    );
    setDirty(true);
  }
  const hasText = encounter.transcript.some(
    (segment) => segment.text.trim().length >= 3,
  );
  return (
    <section className="panel medical-analysis" aria-label="Разбор MedSecretar">
      <div className="panel-heading">
        <div>
          <h2>
            <Activity size={20} />
            Разбор разговора
          </h2>
          <p className="hint">Факты, цитаты и проверенные роли участников.</p>
        </div>
        <span className="badge">MedSecretar</span>
      </div>
      <div className="medical-body">
        <AudioInput
          key={encounter.id}
          encounterId={encounter.id}
          inputVersion={encounter.input_version}
          features={features}
          disabled={workspaceDirty || Boolean(busy)}
          onDirty={setAudioDirty}
          onApplying={onApplyingAudio}
          onUse={onUpdate}
        />
        <details className="medical-analysis-details">
          <summary>Разбор и роли участников</summary>
          {workspaceDirty && (
            <p role="status">
              Сначала сохраните изменения текста и карточки приёма.
            </p>
          )}
          {!record && (
            <Button
              variant="primary"
              disabled={
                !hasText || workspaceDirty || Boolean(busy) || audioDirty
              }
              onClick={() =>
                run("analyze", async () => {
                  accept(
                    await api<MedicalLink>(
                      `/encounters/${encounter.id}/medical`,
                      "POST",
                      { expected_input_version: encounter.input_version },
                    ),
                  );
                })
              }
            >
              {busy === "analyze"
                ? "Разбираем разговор…"
                : "Разобрать сохранённый текст"}
            </Button>
          )}
          {link?.stale && (
            <div className="notice warning">
              <p>
                Текст приёма изменён. Этот разбор сохранён для просмотра;
                выполните новый разбор перед применением.
              </p>
              <Button
                disabled={workspaceDirty || Boolean(busy) || !hasText}
                onClick={() =>
                  run("analyze", async () => {
                    accept(
                      await api<MedicalLink>(
                        `/encounters/${encounter.id}/medical`,
                        "POST",
                        { expected_input_version: encounter.input_version },
                      ),
                    );
                  })
                }
              >
                Разобрать обновлённый текст
              </Button>
            </div>
          )}
          {record && draft && (
            <>
              <p className="hint">
                Запись №{record.id} · версия {record.version} ·{" "}
                {record.status === "confirmed"
                  ? "Подтверждено врачом"
                  : "Черновик"}{" "}
                ·{" "}
                {record.extraction_mode === "ollama"
                  ? `Модель: ${record.extraction_model}`
                  : record.extraction_mode === "rules"
                    ? "Извлечение по правилам"
                    : "Режим старой записи"}
              </p>
              {record.extraction_warning && (
                <p className="notice warning" role="status">
                  {record.extraction_warning}
                </p>
              )}
              <details>
                <summary>Исходный текст разбора</summary>
                <pre className="medical-source">{record.transcript}</pre>
              </details>
              <SpeakerRolesPanel
                speakers={transcriptSpeakers(record.transcript)}
                assignments={roles}
                onChange={(label, assignment) => {
                  setRoles((current) => ({ ...current, [label]: assignment }));
                  setDirty(true);
                }}
                onAnalyze={() =>
                  run("roles", async () => {
                    const response = await medicalApi<RoleAnalysis>(
                      "/speakers/analyze",
                      "POST",
                      { transcript: record.transcript },
                    );
                    setRoles((current) => ({
                      ...current,
                      ...Object.fromEntries(
                        Object.entries(response.speakers).filter(
                          ([label]) => !current[label]?.confirmed,
                        ),
                      ),
                    }));
                    setRoleWarning(response.warning || "");
                    setDirty(true);
                  })
                }
                busy={Boolean(busy) || workspaceDirty || conflict}
                analyzing={busy === "roles"}
                readOnly={locked}
                modelConfigured={Boolean(features?.roles_model)}
                warning={roleWarning}
                dirty={dirty}
                onSave={() =>
                  run("save", async () => {
                    await save();
                    setStatus("Черновик и роли сохранены.");
                  })
                }
              />
              <div className="medical-fields">
                {Object.entries(medicalFields).map(([key, title]) => {
                  const field = key as MedicalField;
                  return (
                    <section key={field} aria-label={title}>
                      <h3>{title}</h3>
                      {!draft[field].length && (
                        <p className="hint">Сведений не найдено.</p>
                      )}
                      {draft[field].map((fact, index) => {
                        const source = link?.source_refs?.find(
                          (ref) =>
                            !dirty &&
                            !link.stale &&
                            !fact.edited &&
                            ref.field === field &&
                            ref.index === index &&
                            ref.quote === fact.source &&
                            ref.input_version === encounter.input_version,
                        );
                        return (
                          <div
                            className="medical-fact"
                            key={`${field}-${index}`}
                          >
                            <label>
                              {title} · {index + 1}
                              <AutoGrowTextarea
                                rows={2}
                                aria-label={`${title} · факт ${index + 1}`}
                                maxLength={500}
                                value={fact.value}
                                disabled={locked || Boolean(busy) || conflict}
                                onChange={(event) =>
                                  change(field, index, event.target.value)
                                }
                              />
                            </label>
                            <p className="hint">
                              {fact.source === "Внесено врачом"
                                ? "Внесено врачом"
                                : `${fact.speaker_label || "Участник не определён"} · ${fact.speaker === "patient" ? "Пациент" : fact.speaker === "doctor" ? "Врач" : "Роль не определена"}`}
                              {fact.edited ? " · Правка врача" : ""}
                            </p>
                            {fact.source !== "Внесено врачом" && (
                              <blockquote>{fact.source}</blockquote>
                            )}
                            {source && (
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => {
                                  const line = document.getElementById(
                                    `asr-source-${source.segment_id}`,
                                  );
                                  const details = line?.closest("details");
                                  if (details) details.open = true;
                                  line?.scrollIntoView({ block: "nearest" });
                                }}
                              >
                                Показать исходную реплику
                              </button>
                            )}
                            {!locked && (
                              <button
                                className="text-button"
                                disabled={Boolean(busy) || conflict}
                                aria-label={`Удалить ${title} · факт ${index + 1}`}
                                onClick={() => {
                                  setDraft(
                                    (current) =>
                                      current && {
                                        ...current,
                                        [field]: current[field].filter(
                                          (_, position) => index !== position,
                                        ),
                                      },
                                  );
                                  setDirty(true);
                                }}
                              >
                                <Trash2 size={14} />
                                Удалить факт
                              </button>
                            )}
                          </div>
                        );
                      })}
                      {!locked && (
                        <button
                          className="text-button"
                          disabled={Boolean(busy) || conflict}
                          onClick={() => {
                            setDraft(
                              (current) =>
                                current && {
                                  ...current,
                                  [field]: [
                                    ...current[field],
                                    {
                                      value: "",
                                      source: "Внесено врачом",
                                      speaker: "doctor",
                                      speaker_label: null,
                                      edited: true,
                                    },
                                  ],
                                },
                            );
                            setDirty(true);
                          }}
                        >
                          <Plus size={14} />
                          Добавить: {title.toLowerCase()}
                        </button>
                      )}
                    </section>
                  );
                })}
              </div>
              {!locked && (
                <div className="button-row">
                  <Button
                    disabled={
                      !dirty || Boolean(busy) || workspaceDirty || conflict
                    }
                    onClick={() =>
                      run("save", async () => {
                        await save();
                        setStatus("Черновик сохранён.");
                      })
                    }
                  >
                    Сохранить разбор
                  </Button>
                  <Button
                    variant="primary"
                    disabled={Boolean(busy) || workspaceDirty || conflict}
                    onClick={() =>
                      run("confirm", async () => {
                        const current = dirty ? await save() : record;
                        const confirmed = await medicalApi<MedicalRecord>(
                          `/encounters/${current.id}/confirm`,
                          "POST",
                          { expected_version: current.version },
                        );
                        accept({ ...link!, record: confirmed });
                        setStatus("Медицинская запись подтверждена.");
                      })
                    }
                  >
                    Проверил и подтверждаю разбор
                  </Button>
                </div>
              )}
              {record.status === "confirmed" && !link?.stale && (
                <>
                  <p className="hint">
                    При применении найденные факты заменят соответствующие поля
                    карточки. Поля без новых сведений сохранятся. Температура
                    попадёт в заметки врача.
                  </p>
                  <Button
                    variant="primary"
                    disabled={workspaceDirty || Boolean(busy) || conflict}
                    onClick={() =>
                      run("apply", async () => {
                        const updated = await api<Encounter>(
                          `/encounters/${encounter.id}/medical/apply`,
                          "POST",
                          {
                            expected_version: record.version,
                            expected_input_version: encounter.input_version,
                            card_fingerprint: link!.card_fingerprint,
                          },
                        );
                        onUpdate(updated);
                        await reload();
                        setStatus(
                          "Проверенные сведения перенесены в карточку.",
                        );
                      })
                    }
                  >
                    Применить проверенный разбор к карточке
                  </Button>
                </>
              )}
            </>
          )}
          {busy && (
            <p role="status">
              {busy === "analyze"
                ? "Обрабатываем текст…"
                : "Сохраняем изменения…"}
            </p>
          )}
          {status && <p role="status">{status}</p>}
          {error && <p role="alert">{error}</p>}
          {conflict && (
            <div className="notice warning">
              <p>
                Правки не перезаписаны. Скопируйте нужные изменения перед
                загрузкой последней версии.
              </p>
              <Button onClick={() => run("reload", reload)}>
                Загрузить актуальный разбор
              </Button>
            </div>
          )}
        </details>
      </div>
    </section>
  );
}
