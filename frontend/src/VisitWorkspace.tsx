import MedicalAnalysis from "./MedicalAnalysis";
import { PatientModal } from "./PatientForms";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCheck,
  ChevronRight,
  FileText,
  Globe,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  ShieldCheck,
  Pencil,
  Trash2,
  X,
} from "./WorkspaceIcons";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import DocumentSuggestions from "./DocumentSuggestions";

import type { Encounter, Segment } from "./domain";
import { date, FIELD_LABELS, STATUS, TEMPLATES } from "./domain";
import { Button, Empty, Modal } from "./ui";
export function VisitWorkspace({
  encounter: e,
  setEncounter,
  refresh,
  action,
  busy,
  notify,
  setDirty,
  openDoc,
  lang,
  back,
  ask,
}: {
  encounter: Encounter;
  setEncounter: (e: Encounter) => void;
  refresh: () => Promise<void>;
  action: (k: string, f: () => Promise<void>) => Promise<void>;
  busy: string;
  notify: (s: string, err?: boolean) => void;
  setDirty: (b: boolean) => void;
  openDoc: (id: string) => Promise<void>;
  lang: string;
  back: () => void;
  ask: (t: string, s: string, f: () => Promise<void>) => void;
}) {
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const [tab, setTab] = useState("record"),
    [segments, setSegments] = useState<Segment[]>(e.transcript),
    [card, setCard] = useState(e.card),
    [notes, setNotes] = useState(e.notes),
    [textDirty, setTextDirty] = useState(false),
    [cardDirty, setCardDirty] = useState(false),
    [job, setJob] = useState(""),
    [stage, setStage] = useState(""),
    [translation, setTranslation] = useState(false),
    [docType, setDocType] = useState(""),
    [study, setStudy] = useState(""),
    [reason, setReason] = useState(""),
    [docNotes, setDocNotes] = useState(""),
    [docLang, setDocLang] = useState("ru"),
    [focusSource, setFocusSource] = useState<number | null>(null),
    [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [editingText, setEditingText] = useState(false);
  const [patientOpen, setPatientOpen] = useState(false);
  const [patientPinned, setPatientPinned] = useState(false);
  const [patientEditing, setPatientEditing] = useState(false);
  const patientRef = useRef<HTMLDivElement>(null);
  const actionMenuRef = useRef<HTMLDetailsElement>(null);
  const patientTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!actionMenuRef.current?.contains(event.target as Node))
        actionMenuRef.current?.removeAttribute("open");
      if (!patientRef.current?.contains(event.target as Node)) {
        setPatientOpen(false);
        setPatientPinned(false);
      }
    };
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      clearTimeout(patientTimer.current);
    };
  }, []);
  const [medicalDirty, setMedicalDirty] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setSegments(e.transcript);
    setTextDirty(false);
  }, [JSON.stringify(e.transcript)]);
  useEffect(() => {
    setCard(e.card);
    setNotes(e.notes);
    setCardDirty(false);
  }, [JSON.stringify(e.card), e.notes]);
  useEffect(() => {
    setDirty(textDirty || cardDirty || medicalDirty);
  }, [textDirty, cardDirty, medicalDirty]);
  useEffect(() => {
    if (!job) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const j = await api("/jobs/" + job);
        if (!active) return;
        setStage(j.status);
        if (j.status === "completed") {
          setJob("");
          setEncounter(await api("/encounters/" + e.id));
          notify("Подготовленный разбор открыт. Проверьте поля карточки.");
          await refresh();
          const preferences = await api("/preferences");
          if (preferences.auto_suggestions) setSuggestionsOpen(true);
        } else if (j.status === "failed") {
          setJob("");
          notify(j.error || "Обработка прервана", true);
        } else timer = setTimeout(poll, 600);
      } catch (err) {
        if (active) {
          setJob("");
          notify((err as Error).message, true);
        }
      }
    };
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [job]);
  async function saveText() {
    const next = await api<Encounter>(
      "/encounters/" + e.id + "/transcript",
      "PUT",
      { segments, expected_version: e.input_version },
    );
    setEncounter(next);
    setTextDirty(false);
    return next;
  }
  async function saveCard() {
    const next = await api<Encounter>("/encounters/" + e.id + "/card", "PUT", {
      card,
      notes,
    });
    setEncounter(next);
    setCardDirty(false);
    return next;
  }
  function setField(key: string, value: string) {
    setCard({
      ...card,
      [key]: {
        ...card[key],
        value,
        status: value.trim() ? "manual" : "missing",
      },
    });
    setCardDirty(true);
  }
  function confirmField(key: string) {
    setCard({
      ...card,
      [key]: {
        ...card[key],
        status: card[key].status === "confirmed" ? "manual" : "confirmed",
      },
    });
    setCardDirty(true);
  }
  const confirmed = Object.values(card).filter(
    (f) => f.value.trim() && f.status === "confirmed",
  ).length;
  const filled = Object.values(card).filter((f) => f.value.trim()).length;
  return (
    <div className="visit-sheet">
      {patientEditing && (
        <PatientModal
          patient={e.patient}
          close={() => setPatientEditing(false)}
          busy={!!busy}
          save={async (body) => {
            await action("savePatient", async () => {
              await api("/patients/" + e.patient.id, "PUT", body);
              setEncounter(await api("/encounters/" + e.id));
              await refresh();
              setPatientEditing(false);
              notify(t("Сведения пациента сохранены", "Patient details saved"));
            });
          }}
        />
      )}
      {suggestionsOpen && (
        <DocumentSuggestions
          encounterId={e.id}
          close={() => setSuggestionsOpen(false)}
          notify={notify}
          openDoc={openDoc}
          onDone={async () => {
            setEncounter(await api("/encounters/" + e.id));
            await refresh();
          }}
        />
      )}
      <div className="visit-top">
        <button className="text-button muted" onClick={back}>
          ← {t("Все приёмы", "All visits")}
        </button>
        <span
          className={"badge " + (e.status === "completed" ? "green" : "amber")}
        >
          {e.status === "completed"
            ? t("Завершён", "Completed")
            : t("В работе", "In progress")}
        </span>
      </div>
      <div className="page-heading visit-heading">
        <div
          className="visit-person"
          ref={patientRef}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") {
              clearTimeout(patientTimer.current);
              setPatientOpen(true);
            }
          }}
          onPointerLeave={() => {
            if (!patientPinned)
              patientTimer.current = setTimeout(
                () => setPatientOpen(false),
                180,
              );
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) {
              setPatientOpen(false);
              setPatientPinned(false);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setPatientOpen(false);
              setPatientPinned(false);
            }
          }}
        >
          <div>
            <h1>
              <button
                className="patient-name-trigger"
                type="button"
                aria-expanded={patientOpen}
                aria-controls="visit-patient-details"
                onFocus={() => setPatientOpen(true)}
                onClick={() => {
                  const next = !patientPinned;
                  setPatientPinned(next);
                  setPatientOpen(next);
                }}
              >
                {e.patient.name}
                <ChevronRight className="patient-name-chevron" size={16} />
              </button>
            </h1>
            <p className="visit-meta">{e.title}</p>
          </div>
          {patientOpen && (
            <section
              id="visit-patient-details"
              className="patient-details-popover"
              aria-label={t("Сведения пациента", "Patient details")}
            >
              <dl>
                <div>
                  <dt>{t("Дата рождения", "Date of birth")}</dt>
                  <dd>
                    {e.patient.birth_date
                      ? date(e.patient.birth_date)
                      : t("Не указана", "Not specified")}
                  </dd>
                </div>
                <div>
                  <dt>{t("Дата приёма", "Visit date")}</dt>
                  <dd>{date(e.date)}</dd>
                </div>
                {e.patient.note && (
                  <div>
                    <dt>{t("Примечание", "Note")}</dt>
                    <dd>{e.patient.note}</dd>
                  </div>
                )}
              </dl>
              <button
                className="text-button patient-edit"
                type="button"
                onClick={() => {
                  setPatientOpen(false);
                  setPatientPinned(false);
                  setPatientEditing(true);
                }}
              >
                <Pencil size={15} />
                {t("Изменить сведения", "Edit details")}
              </button>
            </section>
          )}
        </div>
        <div className="button-row visit-actions">
          <details
            className="visit-action-menu"
            ref={actionMenuRef}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.currentTarget.removeAttribute("open");
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary
              aria-label={t("Другие действия с приёмом", "More visit actions")}
            >
              ···
            </summary>
            <div
              className="visit-action-options"
              onClick={() => actionMenuRef.current?.removeAttribute("open")}
            >
              <Button
                disabled={!!busy || !!job}
                onClick={() =>
                  action("proposals", async () => {
                    if (textDirty) await saveText();
                    if (cardDirty) await saveCard();
                    setSuggestionsOpen(true);
                  })
                }
              >
                <FileText size={16} />
                {t("Подготовить документы", "Prepare documents")}
              </Button>
              <button
                className="icon-button"
                aria-label="Удалить приём"
                onClick={() =>
                  ask(
                    "Удалить приём?",
                    "Будут удалены текст, карточка, вложения и документы этого приёма.",
                    async () => {
                      await api("/encounters/" + e.id, "DELETE");
                      setDirty(false);
                      await refresh();
                      back();
                    },
                  )
                }
              >
                <Trash2 size={18} />
                <span>{t("Удалить приём", "Delete visit")}</span>
              </button>
            </div>
          </details>
          <Button
            disabled={!!busy || !!job}
            onClick={() =>
              action("status", async () => {
                if (textDirty) await saveText();
                if (cardDirty) await saveCard();
                setEncounter(
                  await api("/encounters/" + e.id + "/status", "PUT", {
                    status: e.status === "completed" ? "draft" : "completed",
                  }),
                );
                await refresh();
                notify(
                  e.status === "completed"
                    ? "Приём возвращён в работу"
                    : "Приём завершён",
                );
              })
            }
          >
            {e.status === "completed" ? (
              <RotateCcw size={16} />
            ) : (
              <CheckCheck size={17} />
            )}{" "}
            {e.status === "completed"
              ? t("Вернуть в работу", "Reopen")
              : t("Завершить приём", "Complete visit")}
          </Button>
        </div>
      </div>
      <div
        className="workspace-tabs"
        role="tablist"
        aria-label="Разделы приёма"
      >
        {[
          ["record", t("Приём", "Visit"), BookOpen],
          ["attachments", t("Вложения", "Attachments"), Paperclip],
          ["documents", t("Документы", "Documents"), FileText],
        ].map(([key, title, Icon]) => {
          const I = Icon as any;
          return (
            <button
              key={key as string}
              type="button"
              role="tab"
              aria-selected={tab === key}
              tabIndex={tab === key ? 0 : -1}
              className={tab === key ? "active" : ""}
              onClick={() => setTab(key as string)}
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const buttons = Array.from(
                  event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                    '[role="tab"]',
                  ),
                );
                const index = buttons.indexOf(event.currentTarget);
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? buttons.length - 1
                      : (index +
                          (event.key === "ArrowRight" ? 1 : -1) +
                          buttons.length) %
                        buttons.length;
                buttons[next].focus();
                buttons[next].click();
              }}
            >
              <I size={17} aria-hidden="true" />
              <span className="workspace-tab-label">{title as string}</span>
              {key === "attachments" && (
                <span className="workspace-tab-count">
                  {e.attachments.length}
                </span>
              )}
              {key === "documents" && (
                <span className="workspace-tab-count">
                  {e.documents.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {tab === "record" && (
        <>
          {e.analysis_stale && (
            <p className="sheet-warning" role="status">
              {t(
                "Разбор устарел — проверьте изменения текста.",
                "Analysis outdated — review transcript changes.",
              )}
            </p>
          )}
          <div className="clinical-grid">
            <section className="panel transcript-panel">
              <div className="panel-heading">
                <h2>{t("Разговор", "Conversation")}</h2>
                <button
                  className="text-button transcript-edit"
                  aria-pressed={editingText}
                  onClick={() => setEditingText(!editingText)}
                >
                  <Pencil size={14} />
                  {editingText ? t("Готово", "Done") : t("Изменить", "Edit")}
                </button>
                <span className="subtle">
                  v{e.input_version} · {segments.length}{" "}
                  {t("фрагментов", "segments")}
                </span>
              </div>
              <div className="transcript-tools">
                <span>
                  <span className="green-dot" />
                  {e.scenario_id
                    ? t("Подготовленный сценарий", "Prepared scenario")
                    : t("Ручной ввод", "Manual input")}
                </span>
                {e.analysis && !e.analysis_stale && (
                  <button
                    className="text-button"
                    onClick={() => setTranslation(!translation)}
                  >
                    <Globe size={15} />
                    {translation
                      ? t("Оригинал", "Original")
                      : t("Перевод", "Translation")}
                  </button>
                )}
              </div>
              {translation && e.analysis && !e.analysis_stale ? (
                <div className="translation-box">
                  <span className="tiny-label">
                    {t("ПОДГОТОВЛЕННЫЙ ПЕРЕВОД", "PREPARED TRANSLATION")}
                  </span>
                  <p>{e.analysis.translation}</p>
                  <Button onClick={() => setTranslation(false)}>
                    {t("Вернуться к оригиналу", "Back to original")}
                  </Button>
                </div>
              ) : (
                <div className="transcript-content">
                  {segments.length ? (
                    segments.map((s, i) => (
                      <div
                        className={
                          "transcript-segment " +
                          (/^(врач|doctor)$/i.test(s.speaker.trim())
                            ? "speaker-doctor "
                            : /^(пациент|patient)$/i.test(s.speaker.trim())
                              ? "speaker-patient "
                              : "speaker-unknown ") +
                          (focusSource === i ? "highlighted" : "")
                        }
                        id={"source-" + i}
                        key={i}
                      >
                        <div className="segment-meta">
                          <span
                            className={
                              "speaker " +
                              (/врач|doctor/i.test(s.speaker) ? "doctor" : "")
                            }
                          >
                            {s.speaker || t("Участник", "Speaker")}
                          </span>
                          <span>{s.time || "—"}</span>
                          <button
                            hidden={!editingText}
                            className="icon-button"
                            aria-label={"Удалить фрагмент " + (i + 1)}
                            onClick={() => {
                              setSegments(segments.filter((_, j) => i !== j));
                              setTextDirty(true);
                            }}
                          >
                            <X size={13} />
                          </button>
                        </div>
                        {!editingText ? (
                          <p className="segment-text">
                            {s.text || t("Пустой фрагмент", "Empty segment")}
                          </p>
                        ) : (
                          <textarea
                            aria-label={"Текст фрагмента " + (i + 1)}
                            value={s.text}
                            rows={Math.max(2, Math.ceil(s.text.length / 65))}
                            maxLength={20000}
                            onChange={(ev) => {
                              setSegments(
                                segments.map((seg, j) =>
                                  i === j
                                    ? { ...seg, text: ev.target.value }
                                    : seg,
                                ),
                              );
                              setTextDirty(true);
                            }}
                          />
                        )}
                      </div>
                    ))
                  ) : (
                    <Empty
                      icon={BookOpen}
                      title={t(
                        "Добавьте текст приёма",
                        "Add consultation text",
                      )}
                      text={t(
                        "Запишите разговор или краткие заметки вручную. Карточка также доступна для ручного заполнения.",
                        "Enter the conversation or brief notes manually. You can also fill in the record yourself.",
                      )}
                    />
                  )}
                </div>
              )}
              <div
                className="transcript-bottom"
                hidden={!editingText && !textDirty}
              >
                <Button
                  variant="ghost"
                  disabled={!!job}
                  onClick={() => {
                    setEditingText(true);
                    setSegments([
                      ...segments,
                      {
                        speaker: segments.length % 2 ? "Врач" : "Пациент",
                        text: "",
                        time: "",
                      },
                    ]);
                    setTextDirty(true);
                  }}
                >
                  <Plus size={16} />
                  {t("Добавить фрагмент", "Add segment")}
                </Button>
                <Button
                  disabled={!textDirty || !!busy || !!job}
                  onClick={() =>
                    action("saveText", async () => {
                      await saveText();
                      notify("Текст сохранён");
                    })
                  }
                >
                  {busy === "saveText" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Check size={15} />
                  )}{" "}
                  {t("Сохранить текст", "Save text")}
                </Button>
              </div>
              <MedicalAnalysis
                encounter={e}
                workspaceDirty={textDirty || cardDirty}
                onUpdate={setEncounter}
                onDirty={setMedicalDirty}
              />
              <details className="prepared-analysis">
                <summary>
                  {t("Подготовленный пример", "Prepared example")}
                </summary>
                <div className="process-area">
                  <Button
                    variant="primary"
                    disabled={!!busy || !!job || !e.scenario_id || textDirty}
                    onClick={() =>
                      action("process", async () => {
                        if (cardDirty) await saveCard();
                        const j = await api(
                          "/encounters/" + e.id + "/process",
                          "POST",
                        );
                        setJob(j.id);
                        setStage("queued");
                      })
                    }
                  >
                    {job ? (
                      <Loader2 className="spin" size={17} />
                    ) : (
                      <FileText size={17} />
                    )}{" "}
                    {job
                      ? t("Загрузка разбора…", "Loading prepared analysis…")
                      : t(
                          "Открыть подготовленный разбор",
                          "Open prepared analysis",
                        )}
                    <ArrowRight size={16} />
                  </Button>
                  <p>
                    {job
                      ? t(
                          "Подготовленный результат · имитация обработки",
                          "Prepared result · simulated processing",
                        )
                      : e.scenario_id
                        ? t(
                            "Для исходного текста выбранного сценария",
                            "For the original text of this scenario",
                          )
                        : t(
                            "Для ручного текста заполните карточку самостоятельно",
                            "Fill in the record manually for custom text",
                          )}
                  </p>
                  {job && (
                    <div className="processing-track">
                      <span
                        style={{ width: stage === "queued" ? "30%" : "75%" }}
                      />
                    </div>
                  )}
                </div>
              </details>
            </section>
            <section className="panel clinical-card">
              <div className="panel-heading">
                <h2>{t("Карточка приёма", "Consultation record")}</h2>
                <span className="badge green">
                  {confirmed}/{filled} {t("проверено", "reviewed")}
                </span>
              </div>
              {e.analysis && (
                <details className="analysis-summary">
                  <summary>
                    {t("Резюме и уточнения", "Summary and clarifications")}
                  </summary>
                  <span className="tiny-label">
                    <FileText size={13} />
                    {t("ПОДГОТОВЛЕННОЕ РЕЗЮМЕ", "PREPARED SUMMARY")}
                  </span>
                  <p>{e.analysis.summary}</p>
                  {e.analysis.missing?.length > 0 && (
                    <details>
                      <summary>
                        {t("Требует уточнения", "Needs clarification")} ·{" "}
                        {e.analysis.missing.length}
                      </summary>
                      <ul>
                        {e.analysis.missing.map((m: string) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </details>
              )}
              <div className="card-fields">
                {Object.entries(FIELD_LABELS).map(([key, labels]) => (
                  <details
                    open={
                      key === "complaints" ||
                      card[key].status === "conflict" ||
                      undefined
                    }
                    className={
                      "clinical-field " +
                      (card[key].status === "conflict" ? "conflict" : "")
                    }
                    key={key}
                  >
                    <summary className="clinical-label">
                      <span className="clinical-field-name">
                        {t(...labels)}
                      </span>
                      <span className="field-toggle">
                        <span className="when-closed">
                          {t("Изменить", "Edit")}
                        </span>
                        <span className="when-open">
                          {t("Свернуть", "Collapse")}
                        </span>
                        <ChevronRight size={14} />
                      </span>
                    </summary>
                    <div className={"field-status " + card[key].status}>
                      {STATUS[card[key].status]}
                    </div>
                    <label className="sr-only" htmlFor={"field-" + key}>
                      {t(...labels)}
                    </label>
                    <textarea
                      id={"field-" + key}
                      value={card[key].value}
                      rows={2}
                      maxLength={10000}
                      placeholder={t(
                        "Не указано — заполните вручную",
                        "Not specified — enter manually",
                      )}
                      onChange={(ev) => setField(key, ev.target.value)}
                    />
                    <div className="field-bottom">
                      {card[key].source !== null &&
                      e.analysis &&
                      !e.analysis_stale ? (
                        <button
                          className="source-link"
                          onClick={() => {
                            setTranslation(false);
                            setFocusSource(card[key].source);
                            setTimeout(
                              () =>
                                document
                                  .getElementById("source-" + card[key].source)
                                  ?.scrollIntoView({
                                    behavior:
                                      window.matchMedia(
                                        "(prefers-reduced-motion: reduce)",
                                      ).matches ||
                                      document.documentElement.dataset
                                        .reducedMotion === "true"
                                        ? "auto"
                                        : "smooth",
                                    block: "center",
                                  }),
                              30,
                            );
                          }}
                        >
                          <BookOpen size={12} />
                          {t("Источник", "Source")} ·{" "}
                          {(card[key].source || 0) + 1}
                        </button>
                      ) : (
                        <span className="subtle">
                          {t("Ручное заполнение", "Manual input")}
                        </span>
                      )}
                      <button
                        className={
                          "confirm-field " +
                          (card[key].status === "confirmed" ? "checked" : "")
                        }
                        disabled={!card[key].value.trim()}
                        onClick={() => confirmField(key)}
                      >
                        <Check size={13} />
                        {card[key].status === "confirmed"
                          ? t("Подтверждено", "Confirmed")
                          : t("Подтвердить", "Confirm")}
                      </button>
                    </div>
                  </details>
                ))}
              </div>
              <details className="notes-field">
                <summary>{t("Заметки врача", "Doctor’s notes")}</summary>
                <label className="field">
                  {t("Заметки врача", "Doctor’s notes")}
                  <textarea
                    rows={3}
                    maxLength={10000}
                    value={notes}
                    onChange={(ev) => {
                      setNotes(ev.target.value);
                      setCardDirty(true);
                    }}
                    placeholder={t(
                      "Дополнительные сведения и уточнения",
                      "Additional details and clarifications",
                    )}
                  />
                </label>
              </details>
              <div className="card-actions">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setCard(
                      Object.fromEntries(
                        Object.entries(card).map(([k, v]) => [
                          k,
                          v.value.trim() && v.status !== "conflict"
                            ? { ...v, status: "confirmed" }
                            : v,
                        ]),
                      ),
                    );
                    setCardDirty(true);
                  }}
                >
                  <CheckCheck size={15} />
                  {t("Подтвердить без конфликтов", "Confirm non-conflicting")}
                </Button>
                <Button
                  variant="primary"
                  disabled={!cardDirty || !!busy}
                  onClick={() =>
                    action("saveCard", async () => {
                      await saveCard();
                      notify("Карточка сохранена");
                    })
                  }
                >
                  {busy === "saveCard" ? (
                    <Loader2 className="spin" size={16} />
                  ) : (
                    <Check size={16} />
                  )}{" "}
                  {t("Сохранить", "Save")}
                </Button>
              </div>
              <button
                className="create-sheet-document"
                disabled={!!busy || !!job}
                onClick={() =>
                  action("proposals", async () => {
                    if (textDirty) await saveText();
                    if (cardDirty) await saveCard();
                    setSuggestionsOpen(true);
                  })
                }
              >
                {t("Создать документ", "Create document")}
                <ArrowUpRight size={16} />
              </button>
            </section>
          </div>
          {e.analysis && (
            <details className="panel suggested-docs">
              <summary>
                {t("Предложенные документы", "Suggested documents")}
              </summary>
              <div className="panel-heading">
                <h2>{t("Предложенные документы", "Suggested documents")}</h2>
                <span className="tiny-label">
                  <FileText size={13} />
                  {t("Из сведений приёма", "From visit details")}
                </span>
              </div>
              <div className="suggestion-grid">
                {e.analysis.suggestions.map((s: any) => (
                  <button
                    key={s.type}
                    onClick={() => {
                      setSuggestionsOpen(true);
                    }}
                  >
                    <span className="document-icon">
                      <FileText size={21} />
                    </span>
                    <div>
                      <strong>{t(...TEMPLATES[s.type])}</strong>
                      <p>{s.reason}</p>
                    </div>
                    <ArrowUpRight size={18} />
                  </button>
                ))}
              </div>
            </details>
          )}
        </>
      )}
      {tab === "attachments" && (
        <section className="panel visit-detail-panel">
          <div className="panel-heading">
            <h2>{t("Материалы от клиники", "Clinic attachments")}</h2>
            <Button
              variant="primary"
              disabled={!!busy}
              onClick={() => uploadRef.current?.click()}
            >
              <Plus size={16} />
              {t("Прикрепить справку", "Attach a document")}
            </Button>
            <input
              hidden
              ref={uploadRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(ev) => {
                const file = ev.target.files?.[0];
                if (!file) return;
                ev.target.value = "";
                if (file.size > 20 * 1024 * 1024) {
                  notify("Максимальный размер — 20 МБ", true);
                  return;
                }
                action("upload", async () => {
                  const data = new FormData();
                  data.append("file", file);
                  await api(
                    "/encounters/" + e.id + "/attachments",
                    "POST",
                    data,
                  );
                  setEncounter(await api("/encounters/" + e.id));
                  notify("Файл прикреплён от имени клиники");
                });
              }}
            />
          </div>
          {e.attachments.length ? (
            <div className="document-list">
              {e.attachments.map((a) => (
                <div className="attachment-row" key={a.id}>
                  <span className="document-icon">
                    <Paperclip size={20} />
                  </span>
                  <div>
                    <strong>{a.name}</strong>
                    <span>
                      {a.source} · {(a.size / 1024).toFixed(1)} КБ ·{" "}
                      {date(a.created)}
                    </span>
                  </div>
                  <a
                    className="button"
                    href={"/workspace/api/attachments/" + a.id + "/file"}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("Открыть", "Open")}
                    <ArrowUpRight size={15} />
                  </a>
                  <button
                    className="icon-button"
                    aria-label={"Удалить вложение " + a.name}
                    onClick={() =>
                      ask("Удалить вложение?", a.name, async () => {
                        await api("/attachments/" + a.id, "DELETE");
                        setEncounter(await api("/encounters/" + e.id));
                        notify("Вложение удалено");
                      })
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              icon={Paperclip}
              title={t(
                "Добавьте справку или исследование",
                "Attach a document or test result",
              )}
              text={t(
                "PDF, JPEG или PNG до 20 МБ. Файл будет сохранён; распознавание содержимого пока не подключено.",
                "PDF, JPEG or PNG up to 20 MB. The file is saved; content recognition is not connected.",
              )}
            >
              <Button onClick={() => uploadRef.current?.click()}>
                <Paperclip size={16} />
                {t("Выбрать файл", "Choose file")}
              </Button>
            </Empty>
          )}
          <div className="panel-foot">
            <ShieldCheck size={15} />
            {t(
              "Файлы доступны только после входа в рабочее место.",
              "Files are accessible only after signing in.",
            )}
          </div>
        </section>
      )}
      {tab === "documents" && (
        <section className="panel visit-detail-panel">
          <div className="panel-heading">
            <h2>{t("Документы приёма", "Visit documents")}</h2>
          </div>
          <details className="document-template-picker">
            <summary>
              <Plus size={16} />
              {t("Создать документ", "Create document")}
            </summary>
            <div className="template-grid">
              {Object.entries(TEMPLATES).map(([type, labels]) => (
                <button
                  key={type}
                  onClick={() => {
                    setDocType(type);
                    setStudy("");
                    setReason("");
                    setDocNotes(notes);
                    setDocLang(lang);
                  }}
                >
                  <FileText size={22} />
                  <strong>{t(...labels)}</strong>
                  <span>
                    {t("Создать черновик", "Create draft")}
                    <Plus size={15} />
                  </span>
                </button>
              ))}
            </div>
          </details>
          {e.documents.length ? (
            <div className="document-list">
              {e.documents.map((d) => (
                <button
                  className="document-row"
                  key={d.id}
                  onClick={() => action("doc", () => openDoc(d.id))}
                >
                  <span className="document-icon">
                    <FileText size={21} />
                  </span>
                  <div>
                    <strong>{t(...TEMPLATES[d.type])}</strong>
                    <span>
                      v{d.version} · {date(d.created)}
                    </span>
                  </div>
                  <span
                    className={
                      "badge " + (d.status === "reviewed" ? "green" : "")
                    }
                  >
                    {d.status === "reviewed"
                      ? t("Проверен", "Reviewed")
                      : t("Черновик", "Draft")}
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          ) : (
            <Empty
              icon={FileText}
              title={t("Документов пока нет", "No documents yet")}
              text={t(
                "Документ сохранит снимок сведений. Изменения в карточке не меняют готовые версии.",
                "Each document stores a snapshot. Later changes to the record do not change saved versions.",
              )}
            />
          )}
        </section>
      )}
      {docType && (
        <Modal title={t(...TEMPLATES[docType])} onClose={() => setDocType("")}>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              action("createDoc", async () => {
                if (cardDirty) await saveCard();
                if (textDirty) await saveText();
                const d = await api(
                  "/encounters/" + e.id + "/documents",
                  "POST",
                  {
                    type: docType,
                    language: docLang,
                    study,
                    reason,
                    notes: docNotes,
                  },
                );
                setEncounter(await api("/encounters/" + e.id));
                await refresh();
                setDocType("");
                await openDoc(d.id);
                notify("Черновик сохранён");
              });
            }}
          >
            <div className="notice">
              <FileText size={17} />
              {t(
                "Учебный образец. Проверьте карточку перед созданием и документ перед экспортом.",
                "Educational sample. Review the record before creating a document and review the document before export.",
              )}
            </div>
            <label className="field">
              {t("Язык заголовков документа", "Document heading language")}
              <select
                value={docLang}
                onChange={(ev) => setDocLang(ev.target.value)}
              >
                <option value="ru">Русский</option>
                <option value="en">English</option>
              </select>
            </label>
            {docLang === "en" && (
              <p className="hint">
                {t(
                  "Медицинские значения сохраняются на исходном языке. Автоматический перевод произвольного текста не подключён.",
                  "Clinical values remain in their original language. Arbitrary-text translation is not connected.",
                )}
              </p>
            )}
            {docType === "referral" && (
              <>
                <label className="field">
                  {t("Исследование", "Requested test")}
                  <input
                    required
                    maxLength={2000}
                    value={study}
                    onChange={(ev) => setStudy(ev.target.value)}
                    placeholder={t(
                      "Определяется врачом",
                      "Chosen by the doctor",
                    )}
                  />
                </label>
                <label className="field">
                  {t("Основание", "Reason")}
                  <textarea
                    required
                    maxLength={4000}
                    rows={3}
                    value={reason}
                    onChange={(ev) => setReason(ev.target.value)}
                  />
                </label>
              </>
            )}
            <label className="field">
              {t("Примечания к документу", "Document notes")}
              <textarea
                value={docNotes}
                maxLength={10000}
                rows={3}
                onChange={(ev) => setDocNotes(ev.target.value)}
              />
            </label>
            <div className="modal-actions">
              <Button onClick={() => setDocType("")}>
                {t("Отмена", "Cancel")}
              </Button>
              <Button variant="primary" type="submit" disabled={!!busy}>
                {busy === "createDoc" ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <FileText size={16} />
                )}{" "}
                {t("Создать черновик", "Create draft")}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
