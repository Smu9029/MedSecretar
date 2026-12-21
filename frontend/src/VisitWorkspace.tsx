import { PatientActions } from "./PatientActions";
import type { AudioControls } from "./AudioInput";
import { VoiceSession, type VoiceActivity } from "./VoiceSession";
import {
  TranscriptLegend,
  semanticDescription,
  type SemanticCategory,
} from "./TranscriptLegend";
import AutoGrowTextarea from "./AutoGrowTextarea";
import { L } from "./i18n";
import { tr } from "./i18n";
import MedicalAnalysis from "./MedicalAnalysis";
import PhraseEditor from "./PhraseEditor";
import SpeechDictionary from "./SpeechDictionary";
import VisitPatientDetails from "./VisitPatientDetails";
import VisitTitle from "./VisitTitle";
import {
  ArrowUpRight,
  Minimize2,
  BookOpen,
  ClipboardList,
  Check,
  CheckCheck,
  ChevronRight,
  FileText,
  Globe,
  Loader2,
  MoreHorizontal,
  Paperclip,
  Plus,
  RotateCcw,
  ShieldCheck,
  Search,
  Trash2,
  X,
} from "./WorkspaceIcons";
import {
  useCallback,
  useEffect,
  lazy,
  Suspense,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { flushSync } from "react-dom";
import { api, ApiError } from "./api";
import VisitSpeakerName from "./VisitSpeakerName";
import { useTranscriptAutosave } from "./useTranscriptAutosave";
import { caretAtPoint, textOffset } from "./inline-caret";
import { transcriptMarks } from "./transcript-highlights";
import {
  animateReadingMode,
  preserveTranscriptPosition,
} from "./visit-reading-transition";
import type { MedicalField, MedicalLink } from "./medical";
import { DocumentPaperContents } from "./DocumentPaperContents";
import InlineVisitSheet from "./InlineVisitSheet";
import VisitBlankSheet from "./VisitBlankSheet";
import VisitDocumentPicker, { type VisitDocumentChoice } from "./VisitDocumentPicker";
import "./visit-document-flow.css";
import type { BlankEditorHandle } from "./BlankFilling";
const BlankFilling = lazy(() => import("./BlankFilling"));

import type { Doc, Encounter } from "./domain";
import { date, FIELD_LABELS, STATUS, TEMPLATES, visitRoute } from "./domain";
import { Button, Empty, Modal, usePopover } from "./ui";
function completeCard(card: Encounter["card"]) {
  const next = { ...card };
  for (const key of Object.keys(FIELD_LABELS)) {
    next[key] ??= { value: "", source: null, status: "missing" };
  }
  return next;
}

export function VisitWorkspace({
  encounter: e,
  setEncounter,
  refresh,
  action,
  busy,
  notify,
  setDirty,
  lang,
  back,
  patientDeleted,
  ask,
}: {
  encounter: Encounter;
  setEncounter: Dispatch<SetStateAction<Encounter | null>>;
  refresh: () => Promise<void>;
  action: (k: string, f: () => Promise<void>) => Promise<void>;
  busy: string;
  notify: (s: string, err?: boolean) => void;
  setDirty: (b: boolean) => void;
  lang: string;
  back: () => void;
  patientDeleted: () => void;
  ask: (t: string, s: string, f: () => Promise<void>) => void;
}) {
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const [tab, setTab] = useState("record"),
    [card, setCard] = useState(() => completeCard(e.card)),
    [notes, setNotes] = useState(e.notes),
    [cardDirty, setCardDirty] = useState(false),
    [translation, setTranslation] = useState(false),
    [focusSource, setFocusSource] = useState<number | null>(null);
  const [documentPickerOpen, setDocumentPickerOpen] = useState(false);
  const [inlineDocument, setInlineDocument] = useState<
    { choice: Extract<VisitDocumentChoice, { type: "blank" }>; inputVersion: number; doc?: never } |
    { doc: Doc; choice?: never }
  >();
  const [blankBusy, setBlankBusy] = useState(false);
  const reviewEditor = useRef<BlankEditorHandle>(null);
  const [blankReviewOpen, setBlankReviewOpen] = useState(false);
  const [blankReviewBusy, setBlankReviewBusy] = useState(false);
  const [fullText, setFullText] = useState(
    () => visitRoute(location.hash)?.fullText ?? false,
  );
  const [voicePanelHost, setVoicePanelHost] = useState<HTMLDivElement | null>(
    null,
  );
  const [legendOpen, setLegendOpen] = useState(false);
  const [compactVisit, setCompactVisit] = useState(
    () => matchMedia("(max-width: 900px)").matches,
  );
  const [recordSettingsOpen, setRecordSettingsOpen] = useState(false);
  const recordSettings = usePopover<HTMLDetailsElement>(
    compactVisit && recordSettingsOpen, () => setRecordSettingsOpen(false),
  );
  useEffect(() => {
    const query = matchMedia("(max-width: 900px)");
    const change = () => {
      setCompactVisit(query.matches);
      setRecordSettingsOpen(false);
      setLegendOpen(false);
    };
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  const [voiceActivity, setVoiceActivity] = useState<VoiceActivity>({
    phase: "idle",
    level: 0,
  });
  const audioControlRef = useRef<AudioControls | null>(null);
  const [speechProfile, setSpeechProfile] = useState("standard");
  const [dictionaryReady, setDictionaryReady] = useState(false);
  const [editingPhrase, setEditingPhrase] = useState<number | null>(null);
  const [speechDirty, setSpeechDirty] = useState(false);
  const [applyingAudio, setApplyingAudio] = useState(false);
  const [voiceAnalyzing, setVoiceAnalyzing] = useState(false);
  const [selectedCategory, setSelectedCategory] =
    useState<SemanticCategory | null>(null);
  const [selectedAnnotation, setSelectedAnnotation] = useState<{
    segment: number;
    start: number;
    category: SemanticCategory;
  } | null>(null);
  const { segments, editTranscript, textDirty, saveText, error: transcriptSaveError } =
    useTranscriptAutosave(e, setEncounter, !!busy || applyingAudio || speechDirty || !!voiceActivity.pending);
  const [arrivalFrom, setArrivalFrom] = useState<number | null>(null);
  const previousCount = useRef(e.transcript.length);
  const [medicalLink, setMedicalLink] = useState<MedicalLink | null>(null);
  useEffect(() => {
    const before = previousCount.current;
    previousCount.current = segments.length;
    if (segments.length <= before) return;
    setArrivalFrom(before);
    const timer = setTimeout(() => setArrivalFrom(null), 650);
    return () => {
      clearTimeout(timer);
    };
  }, [segments.length]);
  const marks = transcriptMarks(
    segments,
    textDirty ||
      (medicalLink?.input_version !== undefined &&
        medicalLink.input_version !== e.input_version)
      ? null
      : medicalLink,
  );
  const transcriptPanelRef = useRef<HTMLElement>(null);
  const readingTransition = useRef<{
    expand: boolean;
    controller: AbortController;
  } | null>(null);
  const switchReadingMode = useCallback((expand: boolean) => {
    const current = readingTransition.current;
    if (current?.expand === expand && !current.controller.signal.aborted) return;
    current?.controller.abort();
    const transition = { expand, controller: new AbortController() };
    readingTransition.current = transition;

    function update() {
      preserveTranscriptPosition(transcriptPanelRef.current, () => {
        flushSync(() => {
          setFullText(expand);
          setTab("record");
        });
      });
    }

    void animateReadingMode(expand, update, transition.controller.signal).finally(
      () => {
        if (readingTransition.current === transition)
          readingTransition.current = null;
      },
    );
  }, []);

  useEffect(() => () => readingTransition.current?.controller.abort(), []);
  useEffect(() => {
    const sync = () => {
      const route = visitRoute(location.hash);
      if (route?.id === e.id && route.fullText !== fullText) {
        switchReadingMode(route.fullText);
      } else if (
        route?.id !== e.id ||
        readingTransition.current?.expand !== fullText
      ) {
        readingTransition.current?.controller.abort();
      }
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, [e.id, fullText, switchReadingMode]);
  function textPage(expand: boolean) {
    if (readingTransition.current?.expand === expand) return;
    history.scrollRestoration = "manual";
    history.pushState(
      null,
      "",
      `/app#visit/${encodeURIComponent(e.id)}${expand ? "/text" : ""}`,
    );
    switchReadingMode(expand);
  }
  const [inlineEdit, setInlineEdit] = useState<{
    index: number;
    offset: number;
  } | null>(null);
  const [speakerDirty, setSpeakerDirty] = useState(false);
  const [titleDirty, setTitleDirty] = useState(false);
  const [patientEditing, setPatientEditing] = useState(false);
  const [patientDirty, setPatientDirty] = useState(false);
  const actionMenuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (
        !actionMenuRef.current?.contains(event.target as Node) &&
        !(event.target as Element).closest(".patient-action-menu")
      )
        actionMenuRef.current?.removeAttribute("open");
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  const [medicalDirty, setMedicalDirty] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setCard(completeCard(e.card));
    setNotes(e.notes);
    setCardDirty(false);
  }, [JSON.stringify(e.card), e.notes]);
  useEffect(() => {
    setDirty(
      textDirty ||
        cardDirty ||
        medicalDirty ||
        speechDirty ||
        patientDirty ||
        titleDirty || speakerDirty || blankBusy || blankReviewBusy,
    );
  }, [
    textDirty,
    cardDirty,
    medicalDirty,
    speechDirty,
    patientDirty,
    titleDirty, speakerDirty, blankBusy, blankReviewBusy,
  ]);
  const transcriptLocked =
    !!busy || applyingAudio || speechDirty || !!voiceActivity.pending;

  function openInlineText(index: number, offset: number) {
    setInlineEdit({ index, offset });
    setSelectedAnnotation(null);
  }

  function renameSpeaker(previous: string, next: string) {
    if (transcriptLocked || next === previous) return;
    editTranscript((current) =>
      current.map((part) =>
        part.speaker === previous ? { ...part, speaker: next } : part,
      ),
    );
  }

  function addSegment() {
    if (transcriptLocked || segments.length >= 500) return;
    editTranscript((current) => [
      ...current,
      {
        speaker: current.length % 2 ? "Врач" : "Пациент",
        text: "",
        time: "",
      },
    ]);
    openInlineText(segments.length, 0);
  }

  function openPatientEditor() {
    actionMenuRef.current?.removeAttribute("open");
    actionMenuRef.current?.querySelector("summary")?.focus({ preventScroll: true });
    setPatientEditing(true);
  }

  function saveTitle(title: string) {
    void action("renameVisit", async () => {
      const updated = await api<{ title: string }>(
        "/encounters/" + e.id + "/title",
        "PUT",
        { title },
      );
      setEncounter((current) =>
        current?.id === e.id ? { ...current, title: updated.title } : current,
      );
      setTitleDirty(false);
      await refresh();
    });
  }
  function openPhrase(index: number) {
    if (transcriptLocked || textDirty) return false;
    setInlineEdit(null);
    setSpeechDirty(true);
    setEditingPhrase(index);
    setSelectedAnnotation(null);
    return true;
  }
  function closePhrase(index: number) {
    setEditingPhrase(null);
    setSpeechDirty(false);
    requestAnimationFrame(() => {
      document
        .getElementById("source-" + index)
        ?.querySelector<HTMLElement>("p.visit-edit-surface")
        ?.focus({ preventScroll: true });
    });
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
  const livePreview =
    !textDirty && !speechDirty && medicalLink?.input_version === e.input_version
      ? medicalLink?.preview
      : undefined;
  const previewKeys: Record<string, MedicalField> = {
    complaints: "complaints",
    duration: "duration",
    medications: "medications",
    history: "anamnesis",
  };
  const suggestionsFor = (key: string) => {
    const existing = card[key].value
      .split(/[;\n]/)
      .map((value) => value.trim().toLocaleLowerCase());
    return (livePreview?.[previewKeys[key]] || []).filter(
      (fact, index, all) =>
        fact.value.trim() &&
        !existing.includes(fact.value.trim().toLocaleLowerCase()) &&
        all.findIndex((item) => item.value === fact.value) === index,
    );
  };
  const pendingSuggestions = Object.keys(FIELD_LABELS).reduce(
    (count, key) => count + suggestionsFor(key).length,
    0,
  );
  function acceptSuggestion(key: string, value: string) {
    setCard((previous) => ({
      ...previous,
      [key]: {
        value: [previous[key].value.trim(), value].filter(Boolean).join("; "),
        status:
          !previous[key].value.trim() || previous[key].status === "confirmed"
            ? "confirmed"
            : "manual",
        source: null,
      },
    }));
    setCardDirty(true);
  }
  const confirmed = Object.values(card).filter(
    (f) => f.value.trim() && f.status === "confirmed",
  ).length;
  const filled = Object.values(card).filter((f) => f.value.trim()).length;
  const formSearchLabel = t("Найти бланк или протокол", "Find a form or protocol");
  const cannotOpenDocuments = !!busy || applyingAudio || speechDirty || blankBusy || [
    "requesting", "recording", "transcribing", "saving",
  ].includes(voiceActivity.phase);
  async function showSavedDocument(id: string) {
    const doc = await api<Doc>("/documents/" + id);
    setTab("record");
    setInlineDocument({ doc });
  }
  function leaveSheet(nextTab = "record") {
    if (blankBusy || blankReviewBusy) return;
    setInlineDocument(undefined);
    setTab(nextTab);
  }
  function chooseVisitDocument(choice: VisitDocumentChoice) {
    void action("visitDocument", async () => {
      if (patientDirty) throw new Error(t("Сохраните сведения пациента перед заполнением.", "Save patient details before filling a form."));
      const savedText = await saveText();
      const savedCard = cardDirty ? await saveCard() : savedText;
      if (choice.type === "blank") {
        setBlankBusy(false);
        setInlineDocument({ choice, inputVersion: savedCard.input_version });
      } else {
        const previous = savedCard.documents.find((d) => d.type === choice.template);
        const existing = previous ? await api<Doc>("/documents/" + previous.id) : undefined;
        if (existing?.snapshot?.input_version === savedCard.input_version) setInlineDocument({ doc: existing! });
        else {
          const d = await api<{id: string}>("/encounters/" + e.id + "/documents", "POST", {
            type: choice.template, language: lang === "en" ? "en" : "ru",
            from_conversation: true, expected_input_version: savedCard.input_version,
          });
          const [doc, latest] = await Promise.all([
            api<Doc>("/documents/" + d.id), api<Encounter>("/encounters/" + e.id),
          ]);
          setInlineDocument({ doc });
          setEncounter(latest);
          void refresh().catch(() => {});
        }
      }
      setTab("record");
      setDocumentPickerOpen(false);
    });
  }
  const visitActions = (
    <div className="button-row visit-actions">
      {!fullText && <button
        type="button" className="icon-button visit-document-trigger"
        title={formSearchLabel} aria-label={formSearchLabel}
        aria-haspopup="dialog" aria-expanded={documentPickerOpen}
        disabled={cannotOpenDocuments} onClick={() => setDocumentPickerOpen(true)}
      ><Search size={18} aria-hidden="true" /></button>}
      <details
        className="visit-action-menu"
        ref={actionMenuRef}
        onKeyDown={(event) => {
          if (event.key === "Escape" && event.currentTarget.open) {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.removeAttribute("open");
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}
      >
        <summary
          aria-label={t("Другие действия с приёмом", "More visit actions")}
        >
          <MoreHorizontal size={20} aria-hidden="true" />
        </summary>
        <div className="visit-action-options">
          {inlineDocument?.choice && <button type="button" disabled={blankBusy}
            onClick={() => {
              actionMenuRef.current?.removeAttribute("open");
              setBlankReviewOpen(true);
            }}>
            <FileText size={17} aria-hidden="true" />
            <span>{t("Проверить и скачать PDF", "Review and download PDF")}</span>
          </button>}
          <section
            className="visit-menu-patient"
            aria-label={t("Сведения пациента", "Patient details")}
          >
            <dl>
              {!e.patient.provisional && (
                <div>
                  <dt>{t("Пациент", "Patient")}</dt>
                  <dd>{e.patient.name}</dd>
                </div>
              )}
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
            <PatientActions
              patient={e.patient}
              onEdit={openPatientEditor}
              lang={lang}
              ask={(title, message, run) => {
                actionMenuRef.current?.removeAttribute("open");
                ask(title, message, run);
              }}
              notify={notify}
              onChanged={async (patient) => {
                if (!patient) patientDeleted();
                else
                  setEncounter((current) =>
                    current?.id === e.id
                      ? {
                          ...current,
                          patient: { ...current.patient, ...patient },
                        }
                      : current,
                  );
                await refresh();
              }}
            />
          </section>
          <Button
            disabled={!!busy || applyingAudio || speechDirty}
            onClick={() => {
              actionMenuRef.current?.removeAttribute("open");
              setDocumentPickerOpen(true);
            }}
          >
            <FileText size={16} />
            {t("Подготовить документы", "Prepare documents")}
          </Button>
          <button
            className="icon-button"
            aria-label={tr("Удалить приём")}
            onClick={() => {
              actionMenuRef.current?.removeAttribute("open");
              ask(
                tr("Удалить приём?"),
                tr(
                  "Будут удалены текст, карточка, вложения и документы этого приёма.",
                ),
                async () => {
                  await api("/encounters/" + e.id, "DELETE");
                  setDirty(false);
                  await refresh();
                  back();
                },
              );
            }}
          >
            <Trash2 size={18} />
            <span>{t("Удалить приём", "Delete visit")}</span>
          </button>
        </div>
      </details>
      {!fullText && <Button
        disabled={!!busy || applyingAudio || speechDirty}
        onClick={() =>
          action("status", async () => {
            if (patientDirty)
              throw new Error(
                t(
                  "Сохраните или отмените изменения сведений пациента.",
                  "Save or discard the patient details first.",
                ),
              );
            await saveText();
            if (cardDirty) await saveCard();
            if (e.status !== "completed") {
              await new Promise<void>((resolve) =>
                requestAnimationFrame(() => resolve()),
              );
              await audioControlRef.current?.finish();
            }
            setEncounter(
              await api("/encounters/" + e.id + "/status", "PUT", {
                status: e.status === "completed" ? "draft" : "completed",
              }),
            );
            await refresh();
            notify(
              e.status === "completed"
                ? tr("Приём возвращён в работу")
                : tr("Приём завершён"),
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
      </Button>}
    </div>
  );
  const transcriptTools = (
    <div className="panel-heading visit-transcript-tools">
      {e.analysis?.translation && !e.analysis_stale && (
        <button
          className="icon-button"
          aria-label={
            translation
              ? t("Оригинал", "Original")
              : t("Перевод", "Translation")
          }
          onClick={() => setTranslation(!translation)}
        >
          <Globe size={16} />
        </button>
      )}
      <button
        className={
          "icon-button transcript-expand" + (fullText ? " is-expanded" : "")
        }
        aria-expanded={fullText}
        aria-controls="visit-transcript-content"
        aria-label={
          fullText
            ? t("Свернуть текст", "Collapse transcript")
            : t("Открыть полный текст", "Open full transcript")
        }
        onClick={() => textPage(!fullText)}
      >
        {fullText ? (
          <>
            <Minimize2 size={18} />
            <span>{t("Свернуть текст", "Collapse transcript")}</span>
          </>
        ) : (
          <ArrowUpRight size={19} />
        )}
      </button>
      <span className="subtle">
        v{e.input_version} · {segments.length} {t("фрагментов", "segments")}
      </span>
    </div>
  );
  return (
    <div
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !fullText || event.defaultPrevented ||
            event.nativeEvent.isComposing || (event.target as Element).closest("dialog, input, textarea, select, [contenteditable]")) return;
        event.preventDefault();
        textPage(false);
      }}
      className={
        "visit-sheet visit-focus visit-timeline" +
        (fullText ? " visit-full-text" : "")
      }
    >
      {documentPickerOpen && (
        <VisitDocumentPicker encounter={e} lang={lang} close={() => setDocumentPickerOpen(false)}
          select={chooseVisitDocument} disabled={cannotOpenDocuments} />
      )}
      {blankReviewOpen && inlineDocument?.choice && (
        <Modal title={inlineDocument.choice.form.title} className="form-modal document-viewer library-document-viewer"
          wide onClose={() => {
            if (reviewEditor.current) reviewEditor.current.requestClose();
            else setBlankReviewOpen(false);
          }}>
          <div className="library-editor">
            <Suspense fallback={<p role="status">{t("Открываем бланк…", "Opening form…")}</p>}>
              <BlankFilling ref={reviewEditor} formId={inlineDocument.choice.form.id}
                encounterId={e.id} inputVersion={inlineDocument.inputVersion}
                initialDraftId={inlineDocument.choice.draft?.id} notify={notify}
                onDirtyChange={setBlankReviewBusy} onFinish={() => {
                  setBlankReviewBusy(false);
                  setBlankReviewOpen(false);
                  actionMenuRef.current?.querySelector("summary")?.focus({ preventScroll: true });
                }} />
            </Suspense>
          </div>
        </Modal>
      )}
      <div className="visit-top">
        <button className="text-button muted" onClick={back}>
          ← {t("Все приёмы", "All visits")}
        </button>
      </div>
      <div className="page-heading visit-heading">
        <VisitTitle
          title={e.title}
          label={t("Название приёма", "Visit title")}
          disabled={busy === "renameVisit"}
          onSave={saveTitle}
          onDirty={setTitleDirty}
        />
      </div>
      {patientEditing && (
        <VisitPatientDetails
          key={e.patient.id}
          encounter={e}
          busy={!!busy}
          action={action}
          update={setEncounter}
          refresh={refresh}
          onDirty={setPatientDirty}
          close={() => setPatientEditing(false)}
        />
      )}
      <div className="visit-focus-layout">
        <aside className="visit-focus-aside" hidden={fullText}>
          <div
            className="workspace-tabs"
            role="tablist"
            aria-label={tr("Разделы приёма")}
          >
            {[
              ["record", t("Приём", "Visit"), BookOpen],
              ["overview", t("Краткий обзор", "Overview"), ClipboardList],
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
                  onClick={() => leaveSheet(key as string)}
                  onKeyDown={(event) => {
                    if (
                      ![
                        "ArrowLeft",
                        "ArrowRight",
                        "ArrowUp",
                        "ArrowDown",
                        "Home",
                        "End",
                      ].includes(event.key)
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
                              (["ArrowRight", "ArrowDown"].includes(event.key)
                                ? 1
                                : -1) +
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
          <details
            className="visit-record-settings"
            {...recordSettings}
            open={!compactVisit || recordSettingsOpen}
            onToggle={(event) => {
              if (compactVisit) setRecordSettingsOpen(event.currentTarget.open);
            }}
          >
            <summary>{t("Словарь и цвета", "Dictionary & colours")}</summary>
            <div className="visit-settings-content">
              <TranscriptLegend
                english={lang !== "ru"}
                selected={selectedCategory}
                showDescription={!selectedAnnotation}
                onOpenChange={setLegendOpen}
                onSelect={(category) => {
                  setSelectedCategory(category);
                  setSelectedAnnotation(null);
                }}
              />
              <SpeechDictionary
                lang={lang}
                firstVisit
                onProfile={setSpeechProfile}
                onReady={setDictionaryReady}
                disabled={
                  [
                    "requesting",
                    "recording",
                    "transcribing",
                    "saving",
                  ].includes(voiceActivity.phase) || applyingAudio
                }
              />
            </div>
          </details>
          <VoiceSession
            onToggle={() => audioControlRef.current?.toggle()}
            detachedTrigger={fullText}
            disabled={
              !!busy ||
              e.status === "completed" ||
              !dictionaryReady ||
              textDirty ||
              cardDirty ||
              speechDirty ||
              speakerDirty ||
              !!inlineDocument ||
              applyingAudio
            }
            panelHost={voicePanelHost}
            hiddenTrigger={legendOpen && !compactVisit}
            activity={voiceActivity}
            analyzing={voiceAnalyzing}
            english={lang !== "ru"}
          >
            <MedicalAnalysis
              audioControlRef={audioControlRef}
              profileId={speechProfile}
              onApplying={setApplyingAudio}
              encounter={e}
              workspaceDirty={textDirty || cardDirty || speechDirty || speakerDirty}
              onUpdate={setEncounter}
              onDirty={setMedicalDirty}
              onResult={setMedicalLink}
              onActivity={setVoiceActivity}
              onAnalyzing={setVoiceAnalyzing}
            />
          </VoiceSession>
        </aside>
        <div className="visit-focus-content">
          <div className="visit-timeline-toolbar">
            {inlineDocument ? (
              <button type="button" className="text-button inline-visit-back"
                disabled={blankBusy || blankReviewBusy}
                onClick={() => leaveSheet()}>{t("← К тексту", "← Back to transcript")}</button>
            ) : tab === "record" && transcriptTools}
            {visitActions}
          </div>
          {inlineDocument ? (
            <InlineVisitSheet lang={lang} code={inlineDocument.choice?.form.code}
              dismissDisabled={blankBusy || blankReviewBusy || blankReviewOpen}
              onDismiss={() => {
                leaveSheet();
                requestAnimationFrame(() => {
                  const target = document.querySelector<HTMLElement>(".visit-document-trigger:not(:disabled)") ??
                    document.querySelector<HTMLElement>(".visit-text-back, .transcript-expand");
                  target?.focus({ preventScroll: true });
                });
              }}
              key={inlineDocument.choice ? inlineDocument.choice.draft?.id || inlineDocument.choice.form.id : inlineDocument.doc.id}
              title={inlineDocument.choice?.form.title ?? inlineDocument.doc!.title}>
              {inlineDocument.choice ? (!blankReviewOpen && (
                <VisitBlankSheet encounterId={e.id} version={e.input_version}
                  formId={inlineDocument.choice.form.id} formTitle={inlineDocument.choice.form.title}
                  lang={lang} draftId={inlineDocument.choice.draft?.id} onDirtyChange={setBlankBusy} />
              )) : <article className="document-paper inline-visit-protocol">
                <DocumentPaperContents doc={inlineDocument.doc!} />
              </article>}
            </InlineVisitSheet>
          ) : (<>
          <div hidden={tab !== "record" && tab !== "overview"}>
            {e.analysis_stale && (
              <p className="sheet-warning" role="status">
                {t(
                  "Разбор устарел — проверьте изменения текста.",
                  "Analysis outdated — review transcript changes.",
                )}
              </p>
            )}
            <div className="clinical-grid">
              <section
                ref={transcriptPanelRef}
                className="panel transcript-panel"
                hidden={tab !== "record"}
                aria-label={t("Текст приёма", "Visit transcript")}
              >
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
                  <div
                    className="transcript-content"
                    id="visit-transcript-content"
                  >
                    {segments.length ? (
                      segments.map((s, i) => (
                        <div
                          className={
                            "transcript-segment " +
                            (arrivalFrom !== null && i >= arrivalFrom
                              ? "segment-arriving "
                              : "") +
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
                            <VisitSpeakerName
                              name={tr(s.speaker) || t("Участник", "Speaker")}
                              label={t("Изменить имя говорящего", "Edit speaker name")}
                              disabled={transcriptLocked}
                              onRename={(next) => renameSpeaker(s.speaker, next)}
                              onDirty={setSpeakerDirty}
                            />
                            <span>{s.time || "—"}</span>
                          </div>
                          {editingPhrase === i ? (
                            <PhraseEditor
                              segment={s}
                              previous={i > 0 ? segments[i - 1] : undefined}
                              capacity={500 - segments.length + 1}
                              lang={lang}
                              onDirty={setSpeechDirty}
                              onCancel={() => closePhrase(i)}
                              onRemove={() => {
                                editTranscript((current) =>
                                  current.filter((_, index) => index !== i),
                                );
                                closePhrase(i);
                              }}
                              onSave={async (parts, mergePrevious) => {
                                setApplyingAudio(true);
                                try {
                                  const start =
                                    mergePrevious && i > 0 ? i - 1 : i;
                                  const nextSegments = [
                                    ...segments.slice(0, start),
                                    ...parts,
                                    ...segments.slice(i + 1),
                                  ];
                                  const next = await api<Encounter>(
                                    "/encounters/" + e.id + "/transcript",
                                    "PUT",
                                    {
                                      segments: nextSegments,
                                      expected_version: e.input_version,
                                    },
                                  );
                                  setEncounter(next);
                                  closePhrase(i);
                                  setSelectedAnnotation(null);
                                  notify(
                                    t("Реплика сохранена", "Utterance saved"),
                                  );
                                } finally {
                                  setApplyingAudio(false);
                                }
                              }}
                            />
                          ) : inlineEdit?.index === i ? (
                            <AutoGrowTextarea
                              className="segment-text visit-edit-surface visit-inline-transcript"
                              aria-label={tr("Текст фрагмента ") + (i + 1)}
                              value={s.text}
                              rows={1}
                              maxLength={20000}
                              readOnly={transcriptLocked}
                              initialSelection={inlineEdit.offset}
                              onBlur={() =>
                                setInlineEdit((current) =>
                                  current?.index === i ? null : current,
                                )
                              }
                              onChange={(event) => {
                                const text = event.target.value;
                                editTranscript((current) =>
                                  current.map((part, index) =>
                                    index === i ? { ...part, text } : part,
                                  ),
                                );
                              }}
                            />
                          ) : (
                            <p
                              className="segment-text visit-edit-surface"
                              data-editable={!transcriptLocked}
                              tabIndex={transcriptLocked ? undefined : 0}
                              onClick={(event) => {
                                if (
                                  transcriptLocked ||
                                  (event.target as Element).closest("button")
                                )
                                  return;
                                const element = event.currentTarget;
                                // A deliberate drag can copy text without opening the editor.
                                const selection = window.getSelection();
                                if (
                                  selection && !selection.isCollapsed &&
                                  element.contains(selection.anchorNode) &&
                                  element.contains(selection.focusNode)
                                ) return;
                                const touch =
                                  (event.nativeEvent as PointerEvent)
                                    .pointerType === "touch" ||
                                  matchMedia("(pointer: coarse)").matches;
                                const caret = touch
                                  ? null
                                  : caretAtPoint(
                                      element,
                                      event.clientX,
                                      event.clientY,
                                    );
                                const offset = caret
                                  ? Math.min(
                                      s.text.length,
                                      textOffset(element, caret),
                                    )
                                  : s.text.length;
                                flushSync(() => openInlineText(i, offset));
                              }}
                              onContextMenu={(event) => {
                                if ((event.target as Element).closest("button")) return;
                                const selection = window.getSelection();
                                if (selection && !selection.isCollapsed) return;
                                if (openPhrase(i)) event.preventDefault();
                              }}
                              onKeyDown={(event) => {
                                if (transcriptLocked || event.target !== event.currentTarget) return;
                                if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                                  if (openPhrase(i)) event.preventDefault();
                                  return;
                                }
                                if (event.key !== "Enter") return;
                                event.preventDefault();
                                openInlineText(i, s.text.length);
                              }}
                            >
                              {marks[i]?.length
                                ? (() => {
                                    let cursor = 0;
                                    const pieces: React.ReactNode[] = [];
                                    for (const mark of marks[i]) {
                                      pieces.push(
                                        s.text.slice(cursor, mark.start),
                                      );
                                      pieces.push(
                                        <button
                                          type="button"
                                          className={
                                            "transcript-annotation semantic-" +
                                            mark.category
                                          }
                                          key={mark.start}
                                          aria-label={
                                            semanticDescription(
                                              mark.category,
                                              lang !== "ru",
                                            ).label +
                                            ": " +
                                            s.text.slice(mark.start, mark.end)
                                          }
                                          aria-expanded={
                                            selectedAnnotation?.segment === i &&
                                            selectedAnnotation.start ===
                                              mark.start
                                          }
                                          aria-controls={
                                            "annotation-detail-" + i
                                          }
                                          onKeyDown={(event) => {
                                            if (event.key === "Escape") {
                                              setSelectedAnnotation(null);
                                              setSelectedCategory(null);
                                            }
                                          }}
                                          onClick={() => {
                                            const same =
                                              selectedAnnotation?.segment ===
                                                i &&
                                              selectedAnnotation.start ===
                                                mark.start;
                                            setSelectedAnnotation(
                                              same
                                                ? null
                                                : {
                                                    segment: i,
                                                    start: mark.start,
                                                    category: mark.category,
                                                  },
                                            );
                                            setSelectedCategory(
                                              same ? null : mark.category,
                                            );
                                          }}
                                        >
                                          {s.text.slice(mark.start, mark.end)}
                                        </button>,
                                      );
                                      cursor = mark.end;
                                    }
                                    pieces.push(s.text.slice(cursor));
                                    return pieces;
                                  })()
                                : s.text ||
                                  t("Пустой фрагмент", "Empty segment")}
                            </p>
                          )}
                          <div
                            id={"annotation-detail-" + i}
                            hidden={
                              inlineEdit?.index === i ||
                              editingPhrase !== null ||
                              selectedAnnotation?.segment !== i ||
                              !marks[i]?.some(
                                (mark) =>
                                  mark.start === selectedAnnotation?.start,
                              )
                            }
                            className="transcript-annotation-detail"
                          >
                            {selectedAnnotation?.segment === i && (
                              <>
                                <div className="annotation-detail-heading">
                                  <strong
                                    className={
                                      "semantic-" + selectedAnnotation.category
                                    }
                                  >
                                    {
                                      semanticDescription(
                                        selectedAnnotation.category,
                                        lang !== "ru",
                                      ).label
                                    }
                                  </strong>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label={t(
                                      "Закрыть пояснение",
                                      "Close explanation",
                                    )}
                                    onClick={() => {
                                      setSelectedAnnotation(null);
                                      setSelectedCategory(null);
                                      document
                                        .getElementById("source-" + i)
                                        ?.querySelector<HTMLButtonElement>(
                                          '[aria-expanded="true"]',
                                        )
                                        ?.focus();
                                    }}
                                  >
                                    <X size={15} />
                                  </button>
                                </div>
                                <p>
                                  {
                                    semanticDescription(
                                      selectedAnnotation.category,
                                      lang !== "ru",
                                    ).description
                                  }
                                </p>
                                <span className="annotation-detail-source">
                                  {tr(s.speaker) || t("Участник", "Speaker")}
                                  {s.time ? " · " + s.time : ""} ·{" "}
                                  {t("Источник в тексте", "Verbatim source")}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      ))
                    ) : (
                      <Empty
                        icon={BookOpen}
                        title={t(
                          "Добавьте текст приёма",
                          "Add consultation text",
                        )}
                        text=""
                      >
                        <Button
                          onClick={addSegment}
                          disabled={transcriptLocked}
                        >
                          {t("Добавить текст", "Add text")}
                        </Button>
                      </Empty>
                    )}
                  </div>
                )}
                {(!translation || !e.analysis || e.analysis_stale) &&
                  (segments.length > 0 || textDirty) && (
                    <div className="transcript-bottom">
                      <Button
                        variant="ghost"
                        disabled={transcriptLocked || segments.length >= 500}
                        onClick={addSegment}
                      >
                        <Plus size={16} />
                        {t("Добавить фрагмент", "Add segment")}
                      </Button>
                      {transcriptSaveError && (
                        <span className="transcript-save-error" role="status">
                          {transcriptSaveError instanceof ApiError && transcriptSaveError.status === 409
                            ? t("Текст изменён в другом окне. Эти правки не записаны. ", "The transcript changed in another window. These edits weren’t saved. ")
                            : t("Правки не сохранены. ", "Edits weren’t saved. ")}
                          <button
                            type="button"
                            className="text-button"
                            disabled={transcriptLocked}
                            onClick={() => void action("retryTranscript", async () => { await saveText(); })}
                          >
                            {t("Повторить", "Retry")}
                          </button>
                        </span>
                      )}
                    </div>
                  )}
              </section>
              <section
                className="panel clinical-card"
                hidden={tab !== "overview"}
              >
                <div className="panel-heading">
                  <h2>{t("Краткий обзор", "Overview")}</h2>
                  <span className="badge green">
                    {filled
                      ? `${confirmed}/${filled} ${t("проверено", "reviewed")}`
                      : pendingSuggestions
                        ? t("Есть предложения", "Suggestions available")
                        : t(
                            "Пока нет заполненных полей",
                            "No fields filled yet",
                          )}
                  </span>
                </div>
                {livePreview && (
                  <p className="live-facts-intro">
                    {t(
                      "Найденное в речи показано рядом с полями. Примите нужное или отредактируйте вручную, затем сохраните карточку.",
                      "Speech suggestions appear beside each field. Accept or edit them, then save the record.",
                    )}
                  </p>
                )}
                {!!livePreview?.temperature.length && (
                  <section
                    className="live-facts"
                    aria-label={t(
                      "Температура в разговоре",
                      "Temperature in conversation",
                    )}
                  >
                    <h3>
                      {t("Температура", "Temperature")}
                      <span>{t("Предварительно", "Preliminary")}</span>
                    </h3>
                    {livePreview.temperature
                      .filter(
                        (fact, index, all) =>
                          all.findIndex((item) => item.value === fact.value) ===
                          index,
                      )
                      .map((fact) => {
                        const note =
                          t(
                            "Температура (проверено врачом): ",
                            "Temperature (reviewed by physician): ",
                          ) + fact.value;
                        const added = notes.includes(note);
                        return (
                          <div className="clinical-suggestion" key={fact.value}>
                            <div>
                              <strong>{fact.value}</strong>
                              <blockquote>{fact.source}</blockquote>
                            </div>
                            <button
                              type="button"
                              className="button"
                              disabled={
                                added || !!busy || applyingAudio || speechDirty
                              }
                              onClick={() => {
                                setNotes((previous) =>
                                  [previous.trim(), note]
                                    .filter(Boolean)
                                    .join("\n"),
                                );
                                setCardDirty(true);
                              }}
                            >
                              <Check size={14} />
                              {added
                                ? t("Добавлено", "Added")
                                : t("В заметки", "Add to notes")}
                            </button>
                          </div>
                        );
                      })}
                  </section>
                )}
                {e.analysis && (
                  <details className="analysis-summary" open>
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
                  {Object.entries(FIELD_LABELS).map(([key, labels]) => {
                    const suggestions = suggestionsFor(key);
                    return (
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
                            <span className="clinical-value-preview">
                              {card[key].value ||
                                (suggestions.length
                                  ? t(
                                      "Найдено в разговоре",
                                      "Found in conversation",
                                    )
                                  : t("Не указано", "Not specified"))}
                            </span>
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
                        {suggestions.length > 0 && (
                          <div
                            className="clinical-suggestions"
                            aria-label={
                              t(
                                "Найдено в разговоре: ",
                                "Found in conversation: ",
                              ) + t(...labels)
                            }
                          >
                            {suggestions.map((fact) => (
                              <div
                                className="clinical-suggestion"
                                key={fact.value}
                              >
                                <div>
                                  <small>
                                    {t(
                                      "Из речи · проверьте",
                                      "From speech · review",
                                    )}
                                  </small>
                                  <strong>{fact.value}</strong>
                                  <blockquote>{fact.source}</blockquote>
                                </div>
                                <button
                                  type="button"
                                  className="button"
                                  onClick={() =>
                                    acceptSuggestion(key, fact.value)
                                  }
                                  disabled={
                                    !!busy || applyingAudio || speechDirty
                                  }
                                >
                                  <Check size={14} />
                                  {card[key].value.trim()
                                    ? t("Добавить", "Add")
                                    : t("Принять", "Accept")}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        {(card[key].value.trim() || !suggestions.length) && (
                          <div className={"field-status " + card[key].status}>
                            {tr(STATUS[card[key].status])}
                          </div>
                        )}
                        <label className="sr-only" htmlFor={"field-" + key}>
                          {t(...labels)}
                        </label>
                        <AutoGrowTextarea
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
                                setTab("record");
                                setTranslation(false);
                                setFocusSource(card[key].source);
                                setTimeout(
                                  () =>
                                    document
                                      .getElementById(
                                        "source-" + card[key].source,
                                      )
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
                              (card[key].status === "confirmed"
                                ? "checked"
                                : "")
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
                    );
                  })}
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
                  disabled={!!busy || applyingAudio || speechDirty}
                  onClick={() =>
                    setDocumentPickerOpen(true)
                  }
                >
                  {t("Создать документ", "Create document")}
                  <ArrowUpRight size={16} />
                </button>
              </section>
            </div>
            {tab === "overview" && e.analysis && (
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
                      onClick={() => chooseVisitDocument({ type: "template", template: s.type })}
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
          </div>
          {tab === "documents" && (
            <details className="panel visit-detail-panel visit-materials">
              <summary>{t("Материалы приёма", "Visit materials")}</summary>
              <div className="panel-heading">
                <h2>{t("Материалы от клиники", "Clinic attachments")}</h2>
                <Button
                  variant="primary"
                  disabled={!!busy || applyingAudio || speechDirty}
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
                          {a.source} · {(a.size / 1024).toFixed(1)}{" "}
                          <L text=" КБ ·" /> {date(a.created)}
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
                        aria-label={tr("Удалить вложение ") + a.name}
                        onClick={() =>
                          ask(tr("Удалить вложение?"), a.name, async () => {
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
            </details>
          )}
          {tab === "documents" && (
            <section className="panel visit-detail-panel">
              <div className="panel-heading">
                <h2>{t("Документы приёма", "Visit documents")}</h2>
                <button type="button" className="text-button visit-document-panel-search"
                  disabled={cannotOpenDocuments} onClick={() => setDocumentPickerOpen(true)}>
                  <Search size={15} aria-hidden="true" />{t("Найти бланк", "Find a form")}
                </button>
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
                      disabled={cannotOpenDocuments}
                      onClick={() => chooseVisitDocument({ type: "template", template: type })}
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
                <div className="document-list protocol-list">
                  {e.documents.map((d) => (
                    <button
                      className="document-row"
                      key={d.id}
                      onClick={() => action("doc", () => showSavedDocument(d.id))}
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
          </>)}
          <div className="voice-controls-host" ref={setVoicePanelHost} />
        </div>
      </div>
    </div>
  );
}
