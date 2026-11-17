import { documentNotes } from "./document-notes";
import { L, tr } from "./i18n";
import {
  AlertCircle,
  CheckCheck,
  Download,
  Printer,
  Trash2,
} from "./WorkspaceIcons";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ContentFields, contentsFromSnapshot } from "./DocumentSuggestions";

import type { Doc } from "./domain";
import { date, FIELD_LABELS, TEMPLATES } from "./domain";
import { Button, Modal } from "./ui";
export function DocumentModal({
  doc,
  edit,
  close,
  lang,
  busy,
  review,
  exportDoc,
  remove,
}: {
  doc: Doc;
  edit: (body: any) => Promise<void>;
  close: () => void;
  lang: string;
  busy: boolean;
  review: () => void;
  exportDoc: (f: string) => void;
  remove: () => void;
}) {
  const s = doc.snapshot;
  const [editing, setEditing] = useState(false),
    [contents, setContents] = useState<any>(() => contentsFromSnapshot(s)),
    [editBusy, setEditBusy] = useState(false),
    [editError, setEditError] = useState("");
  const [zoomed, setZoomed] = useState(false);
  const [paperReady, setPaperReady] = useState(false);
  const [closing, setClosing] = useState(false);
  const [paperSize, setPaperSize] = useState({
    width: 360,
    height: 510,
    scale: 0.5,
  });
  const viewportRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLElement>(null);
  const zoomToggleRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  function handleClose() {
    if (closing) return;
    const reduced =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.reducedMotion === "true";
    if (reduced) {
      close();
      return;
    }
    setClosing(true);
    closeTimer.current = setTimeout(close, 160);
  }
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const paper = paperRef.current;
    if (!viewport || !paper || editing) return;
    const measure = () => {
      if (
        zoomed ||
        !viewport.clientWidth ||
        !viewport.clientHeight ||
        !paper.offsetWidth ||
        !paper.offsetHeight
      )
        return;
      const style = getComputedStyle(viewport);
      const width = Math.max(
        1,
        viewport.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
      );
      const height = Math.max(
        1,
        viewport.clientHeight -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom),
      );
      const scale = Math.min(
        1,
        width / paper.offsetWidth,
        height / paper.offsetHeight,
      );
      const next = {
        width: paper.offsetWidth * scale,
        height: paper.offsetHeight * scale,
        scale,
      };
      setPaperReady(true);
      setPaperSize((previous) =>
        Math.abs(previous.scale - scale) < 0.00001 &&
        Math.abs(previous.height - next.height) < 0.1
          ? previous
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(paper);
    return () => observer.disconnect();
  }, [zoomed, editing, doc.id, doc.snapshot]);
  function toggleZoom() {
    setZoomed((value) => !value);
    viewportRef.current?.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }
  async function saveEdited(reviewed: boolean) {
    setEditBusy(true);
    setEditError("");
    try {
      await edit({ ...contents, reviewed });
      setEditing(false);
    } catch (e: any) {
      setEditError(e.message);
    } finally {
      setEditBusy(false);
    }
  }

  const en = s.language === "en";
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const rows: [string, string][] = [
    [en ? "Patient" : "Пациент", s.patient.name],
    [
      en ? "Date of birth" : "Дата рождения",
      s.patient.birth_date
        ? s.patient.birth_date.split("-").reverse().join(".")
        : "—",
    ],
    [en ? "Visit date" : "Дата приёма", date(s.date, en ? "en-GB" : "ru-RU")],
    [en ? "Doctor" : "Врач", s.profile.doctor_name],
    [en ? "Clinic" : "Клиника", s.profile.clinic_name],
  ];
  for (const [key, ru, eng] of [
    ["specialty", "Специальность", "Specialty"],
    ["position", "Должность", "Position"],
    ["clinic_address", "Адрес клиники", "Clinic address"],
  ])
    if (s.profile[key]) rows.push([en ? eng : ru, s.profile[key]]);
  if (doc.type === "protocol")
    Object.entries(FIELD_LABELS).forEach(([k, labels]) =>
      rows.push([
        labels[en ? 1 : 0],
        s.fields[k]?.value || (en ? "Not specified" : "Не указано"),
      ]),
    );
  if (doc.type === "referral")
    rows.push(
      [en ? "Requested test" : "Исследование", s.study || "—"],
      [en ? "Reason" : "Основание", s.reason || "—"],
    );
  if (doc.type === "attendance")
    rows.push([
      en ? "Statement" : "Содержание",
      en
        ? s.statement ||
          "The patient attended the consultation on the date above."
        : s.statement || "Пациент посетил приём в указанную дату.",
    ]);
  if (s.profile.signature_text)
    rows.push([
      en ? "Signature line" : "Строка подписи",
      s.profile.signature_text,
    ]);
  if (s.notes)
    rows.push([
      en ? "Doctor’s notes" : "Заметки врача",
      documentNotes(s.notes),
    ]);
  const unconfirmed =
    doc.type === "protocol" &&
    Object.values(s.fields).some(
      (v: any) => v.value.trim() && v.status !== "confirmed",
    );
  const paperContent = (
    <>
      <div className="paper-disclaimer">
        {en
          ? "EDUCATIONAL SAMPLE · NOT AN OFFICIAL DOCUMENT"
          : "УЧЕБНЫЙ ОБРАЗЕЦ · НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ"}
      </div>
      <h1>{TEMPLATES[doc.type][en ? 1 : 0]}</h1>
      {rows.map(([label, value], i) => (
        <div className="paper-field" key={i}>
          <strong>{label}</strong>
          <p>{value}</p>
        </div>
      ))}
      <div className="paper-sign">
        {en ? "Signature" : "Подпись"}: ____________________
      </div>
      <footer>
        {en ? "Priem · " : "Приём · "}
        {s.version_label}
      </footer>
    </>
  );
  return (
    <>
      {!editing &&
        createPortal(
          <div className="document-print-copy" aria-hidden="true">
            <article className="document-paper">{paperContent}</article>
          </div>,
          document.body,
        )}
      <Modal
        title={t("Просмотр документа", "Document preview")}
        onClose={handleClose}
        className={
          "document-viewer" +
          (closing ? " is-closing" : "") +
          (editing ? " is-editing" : "")
        }
        wide
      >
        <div className="document-toolbar no-print">
          <span
            className={
              "badge " + (doc.status === "reviewed" ? "green" : "amber")
            }
          >
            {doc.status === "reviewed"
              ? t("Проверен", "Reviewed")
              : t("Черновик", "Draft")}
          </span>
          <span className="subtle">
            {t("Снимок данных при создании", "Snapshot from creation time")}
          </span>
          <button
            className="icon-button"
            aria-label={tr("Удалить документ")}
            onClick={remove}
          >
            <Trash2 size={17} />
          </button>
        </div>
        {doc.status === "draft" && (
          <button
            className="button draft-edit-button"
            onClick={() => {
              setContents(contentsFromSnapshot(s));
              setEditing(!editing);
            }}
          >
            {editing ? tr("Вернуться к просмотру") : tr("Редактировать поля")}
          </button>
        )}
        {editing ? (
          <form
            className="draft-editor"
            onSubmit={(ev) => {
              ev.preventDefault();
              saveEdited(false);
            }}
          >
            <ContentFields
              value={contents}
              onChange={setContents}
              type={doc.type}
            />
            {editError && <p role="alert">{tr(editError)}</p>}
            <div className="button-row">
              <button className="button" disabled={editBusy}>
                <L text="Сохранить черновик" />
              </button>
              <button
                className="button primary"
                type="button"
                disabled={editBusy}
                onClick={(ev) => {
                  if (ev.currentTarget.closest("form")?.reportValidity())
                    saveEdited(true);
                }}
              >
                <L text="Сохранить и подтвердить" />
              </button>
            </div>
            <p className="hint">
              <L text="Подтверждая, вы принимаете все сведения документа. После подтверждения версия неизменяема." />
            </p>
          </form>
        ) : (
          <div
            ref={viewportRef}
            className={"document-viewport" + (zoomed ? " is-zoomed" : "")}
            aria-label={t("Область документа", "Document area")}
          >
            <div
              className="document-paper-stage"
              data-ready={paperReady || zoomed}
              style={
                zoomed
                  ? undefined
                  : { width: paperSize.width, height: paperSize.height }
              }
            >
              <article
                ref={paperRef}
                className="document-paper"
                style={
                  zoomed
                    ? undefined
                    : { transform: `scale(${paperSize.scale})` }
                }
              >
                {paperContent}
              </article>
              {!zoomed && (
                <button
                  type="button"
                  className="document-zoom-hit no-print"
                  aria-label={t("Увеличить документ", "Enlarge document")}
                  onClick={() => {
                    toggleZoom();
                    zoomToggleRef.current?.focus();
                  }}
                />
              )}
            </div>
          </div>
        )}
        {!editing && unconfirmed && (
          <div className="notice warning no-print">
            <AlertCircle size={17} />
            {t(
              "В снимке есть неподтверждённые поля. Подтвердите их в карточке, сохраните и создайте новую версию протокола.",
              "This snapshot has unconfirmed fields. Confirm them in the record, save, and create a new protocol version.",
            )}
          </div>
        )}
        {!editing && (
          <div className="document-actions no-print">
            <button
              type="button"
              ref={zoomToggleRef}
              className="text-button document-zoom-toggle"
              aria-pressed={zoomed}
              onClick={toggleZoom}
            >
              {zoomed
                ? t("Уместить лист", "Fit page")
                : t("Увеличить", "Enlarge")}
            </button>
            {doc.status === "draft" ? (
              <Button
                variant="primary"
                disabled={busy || unconfirmed}
                onClick={review}
              >
                <CheckCheck size={17} />
                {t("Проверено врачом", "Reviewed by doctor")}
              </Button>
            ) : (
              <>
                <Button disabled={busy} onClick={() => exportDoc("docx")}>
                  <Download size={16} />
                  DOCX
                </Button>
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => exportDoc("pdf")}
                >
                  <Download size={16} />
                  PDF
                </Button>
                <Button disabled={busy} onClick={() => window.print()}>
                  <Printer size={16} />
                  {t("Печать", "Print")}
                </Button>
              </>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
