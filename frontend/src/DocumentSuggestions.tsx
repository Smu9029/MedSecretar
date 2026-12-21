import { Dialog } from "./ui";
import { DateField, localDate } from "./DateField";
import { date as formatDate } from "./domain";
import { L, tr, useLanguage } from "./i18n";
import ReviewHint, { type ReviewCandidate } from "./ReviewHint";
import { useEffect, useRef, useState } from "react";
import {
  FileText,
  ArrowRight,
  X,
  Printer,
  Download,
  Check,
  RotateCcw,
} from "./WorkspaceIcons";
import { api, download } from "./api";
import PDFPreview, { type PDFPreviewHandle } from "./PDFPreview";
const labels: Record<string, string> = {
  complaints: "Жалобы",
  duration: "Длительность симптомов",
  history: "Анамнез",
  allergies: "Аллергии",
  medications: "Лекарства",
  research: "Результаты исследований",
  temperature: "Температура",
};
export function contentsFromSnapshot(s: any) {
  return {
    patient_name: s.patient.name,
    birth_date: s.patient.birth_date || "",
    date: s.date.slice(0, 10),
    doctor_name: s.profile.doctor_name,
    clinic_name: s.profile.clinic_name,
    fields: Object.fromEntries(
      Object.entries(s.fields || {}).map(([k, v]: any) => [k, v.value]),
    ),
    study: s.study || "",
    reason: s.reason || "",
    statement:
      s.statement ||
      (s.language === "en"
        ? "The patient attended the consultation on the date above."
        : "Пациент посетил приём в указанную дату."),
    notes: s.notes || "",
  };
}
export function ContentFields({
  value,
  onChange,
  type,
  pending = {},
  decide,
  disabled,
}: {
  value: any;
  onChange: (s: any) => void;
  type: string;
  pending?: Record<string, ReviewCandidate>;
  decide?: (field: string, accept: boolean) => void;
  disabled?: boolean;
}) {
  const { lang } = useLanguage();
  const set = (k: string, v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="document-content-fields">
      <div className="account-fields">
        {[
          ["patient_name", tr("Пациент"), "text"],
          ["birth_date", tr("Дата рождения"), "date"],
          ["date", tr("Дата приёма"), "date"],
          ["doctor_name", tr("Врач"), "text"],
          ["clinic_name", tr("Клиника"), "text"],
        ].map(([key, label, inputType]) =>
          inputType === "date" ? (
            <DateField
              key={key}
              label={label}
              value={value[key] || ""}
              onChange={(v) => set(key, v)}
              required={key !== "birth_date"}
              max={key === "birth_date" ? localDate() : undefined}
            />
          ) : (
            <label className="field" key={key}>
              {tr(label)}
              <input
                type={inputType}
                value={value[key]}
                required={key !== "birth_date"}
                maxLength={key === "patient_name" ? 150 : 200}
                onChange={(e) => set(key, e.target.value)}
              />
            </label>
          ),
        )}
      </div>
      {type === "attendance" && (
        <label className="field">
          <L text="Содержание справки" />
          <textarea
            aria-label={tr("Содержание справки")}
            value={value.statement}
            onChange={(e) => set("statement", e.target.value)}
            rows={3}
            maxLength={4000}
          />
        </label>
      )}
      {type === "referral" && (
        <>
          <label className="field">
            <L text="Исследование" />
            <textarea
              aria-label={tr("Исследование")}
              value={value.study}
              onChange={(e) => set("study", e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder={tr("Укажите назначенное вами исследование")}
            />
          </label>
          <label className="field">
            <L text="Основание направления" />
            <textarea
              aria-label={tr("Основание направления")}
              value={value.reason}
              onChange={(e) => set("reason", e.target.value)}
              rows={3}
              maxLength={4000}
            />
          </label>
        </>
      )}
      {type === "protocol" &&
        Object.entries(labels).map(([key, label]) => (
          <div key={key}>
          <label className="field">
            {tr(label)}
            <textarea
              aria-label={tr(label)}
              value={value.fields[key] || ""}
              onChange={(e) =>
                onChange({
                  ...value,
                  fields: { ...value.fields, [key]: e.target.value },
                })
              }
              rows={2}
              maxLength={10000}
              placeholder={tr("Не указано — заполните при необходимости")}
            />
          </label>
          {pending[key] && decide && (
            <ReviewHint candidate={pending[key]} label={tr(label)} lang={lang}
              disabled={disabled} accept={() => decide(key, true)} reject={() => decide(key, false)} />
          )}
          </div>
        ))}
      <label className="field">
        <L text="Примечания врача" />
        <textarea
          aria-label={tr("Примечания врача")}
          value={value.notes}
          onChange={(e) => set("notes", e.target.value)}
          rows={2}
          maxLength={10000}
        />
      </label>
    </div>
  );
}
export default function DocumentSuggestions({
  encounterId,
  initialType,
  close,
  notify,
  onDone,
  openDoc,
}: {
  encounterId: string;
  initialType?: string;
  close: () => void;
  notify: (s: string, error?: boolean) => void;
  onDone: () => Promise<void>;
  openDoc: (id: string) => Promise<void>;
}) {
  const [rows, setRows] = useState<any[]>([]),
    [selected, setSelected] = useState(""),
    [value, setValue] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [printed, setPrinted] = useState(""),
    [ready, setReady] = useState(false),
    [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Record<string, ReviewCandidate>>({});
  const { lang } = useLanguage();
  const pdf = useRef<PDFPreviewHandle>(null);
  const proposal = rows.find((r) => r.id === selected);
  useEffect(() => {
    load().catch((e: any) => {
      setFailed(true);
      notify(e.message, true);
    });
  }, []);
  function canLeave() {
    return !busy && (printed || !proposal ||
      (JSON.stringify(value) === JSON.stringify(proposal.contents) &&
       JSON.stringify(pending) === JSON.stringify(proposal.pending_review || {})) ||
      window.confirm(tr("В бланке есть несохранённые изменения. Закрыть без сохранения?")));
  }
  function requestClose() {
    if (canLeave()) close();
  }
  async function load() {
    const next = await api<any[]>("/encounters/" + encounterId + "/proposals");
    setRows(next);
    const first = next.find((r) => r.type === initialType && r.status === "available") ?? next.find((r) => r.status === "available");
    if (first) choose(first);
    else {
      setSelected("");
      setValue(null);
    }
  }
  function choose(r: any) {
    setSelected(r.id);
    setValue(structuredClone(r.contents));
    setPending(r.pending_review || {});
    setReviewed(false);
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  function decide(field: string, useSuggestion: boolean) {
    const candidate = pending[field];
    if (!candidate) return;
    if (useSuggestion) setValue((old: any) => ({
      ...old, fields: { ...old.fields, [field]: old.fields[field]?.trim() || String(candidate.value) },
    }));
    setPending(({ [field]: _, ...rest }) => rest);
    setReviewed(false);
  }
  const hasPending = Object.keys(pending).length > 0;
  async function accept(print: boolean) {
    if (hasPending) return;
    const d = await api(
      "/encounters/" + encounterId + "/proposals/" + selected + "/accept",
      "POST",
      {
        ...value,
        reviewed: print,
        expected_input_version: proposal.input_version,
      },
    );
    await onDone();
    if (print) {
      setPrinted(d.id);
      setReady(false);
      notify("Документ подтверждён и сохранён");
    } else {
      close();
      await openDoc(d.id);
      notify("Черновик сохранён. Его можно редактировать в документах.");
    }
  }
  return (
    <Dialog
      aria-label={printed ? tr("Документ готов к печати") : tr("Подготовка документов")}
      className="modal wide proposal-modal"
      onDismiss={requestClose}
      dismissDisabled={busy}
    >
      <header>
        <div>
          <h2>
            {printed
              ? tr("Документ готов к печати")
              : tr("Подготовка документов")}
          </h2>
        </div>
        <button
          className="icon-button"
          aria-label={tr("Закрыть предложения")}
          disabled={busy}
          onClick={requestClose}
        >
          <X size={21} />
        </button>
      </header>
      {printed ? (
        <>
          <div className="proposal-print-actions">
            <span>
              <Check size={16} />
              <L text="Проверено врачом · сохранённая версия" />
            </span>
            <button
              className="button"
              onClick={() =>
                run(() =>
                  download(
                    "/documents/" + printed + "/export/pdf",
                    "priem-filled.pdf",
                  ),
                )
              }
            >
              <Download size={16} />
              <L text="Скачать PDF" />
            </button>
            <button
              className="button primary"
              disabled={!ready}
              onClick={() => pdf.current?.print()}
            >
              <Printer size={16} />
              <L text="Распечатать" />
            </button>
          </div>
          <PDFPreview
            ref={pdf}
            url={"/workspace/api/documents/" + printed + "/export/pdf"}
            onReady={setReady}
          />
          <footer className="proposal-footer">
            <button
              className="button"
              onClick={() => {
                setPrinted("");
                load().catch((e: any) => notify(e.message, true));
              }}
            >
              <L text="К другим вариантам" />
            </button>
            <button className="button" onClick={close}>
              <L text="Готово" />
            </button>
          </footer>
        </>
      ) : (
        <div className="proposal-layout">
          <aside className="proposal-options">
            <p>
              <L text="Выберите вариант" />
            </p>
            {rows.map((r) => (
              <div key={r.id}>
                <button
                  disabled={busy || r.status !== "available"}
                  className={selected === r.id ? "selected" : ""}
                  onClick={() => { if (r.id !== selected && canLeave()) choose(r); }}
                >
                  <FileText size={20} />
                  <span>
                    <strong>{r.title}</strong>
                    <small>
                      {r.status === "rejected"
                        ? tr("Отклонён")
                        : r.status === "accepted"
                          ? tr("Сохранён")
                          : r.reason}
                    </small>
                  </span>
                  <ArrowRight size={16} />
                </button>
                {r.status === "rejected" && (
                  <button
                    className="text-button proposal-restore"
                    onClick={() =>
                      canLeave() && run(async () => {
                        await api(
                          "/encounters/" +
                            encounterId +
                            "/proposals/" +
                            r.id +
                            "/restore",
                          "POST",
                        );
                        await load();
                      })
                    }
                  >
                    <RotateCcw size={12} />
                    <L text="Вернуть вариант" />
                  </button>
                )}
                {r.status === "accepted" && r.document_id && (
                  <button
                    className="text-button proposal-restore"
                    onClick={() =>
                      canLeave() && run(async () => {
                        close();
                        await openDoc(r.document_id);
                      })
                    }
                  >
                    <L text="Открыть документ" />
                  </button>
                )}
              </div>
            ))}
            <div className="proposal-note">
              <L text="Учебные шаблоны. Подбор по правилам использует сведения приёма; диагнозы и назначения не добавляются автоматически." />
            </div>
          </aside>
          <section className="proposal-editor">
            {value && proposal ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => accept(false));
                }}
              >
                <div className="proposal-editor-heading">
                  <h3>{proposal.title}</h3>
                  <p>
                    <L text="Поля уже заполнены доступными сведениями. Правки относятся к этому документу и не изменяют карточку пациента." />
                  </p>
                </div>
                <section className="visit-protocol-preview"
                  aria-label={lang === "en" ? "Document preview" : "Предпросмотр документа"}>
                  <div className="visit-protocol-preview-kicker">
                    {lang === "en" ? "Draft preview" : "Предпросмотр черновика"}
                    {value.date && <time dateTime={value.date}>{formatDate(value.date)}</time>}
                  </div>
                  <strong>{value.patient_name}</strong>
                  <span>{[value.doctor_name, value.clinic_name].filter(Boolean).join(" · ")}</span>
                  {proposal.type === "protocol" && (
                    <dl>
                      {Object.entries(labels).filter(([key]) => value.fields[key]?.trim() || pending[key]).map(([key, label]) => (
                        <div key={key}>
                          <dt>{tr(label)}</dt>
                          <dd>{value.fields[key]?.trim() || (lang === "en" ? "Pending review" : "На проверку")}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </section>
                {proposal.stale && (
                  <div className="notice warn">
                    <L text="Текст приёма изменён после разбора. Сначала обновите сведения." />
                  </div>
                )}
                <ContentFields
                  value={value}
                  onChange={(next) => { setValue(next); setReviewed(false); }}
                  type={proposal.type}
                  pending={pending}
                  decide={decide}
                  disabled={busy || proposal.stale}
                />
                {hasPending && <p className="visit-document-note" role="status">
                  {lang === "en" ? "Accept or reject the marked suggestions before saving." : "Примите или отклоните отмеченные подсказки перед сохранением."}
                </p>}
                <label className="review-check">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    disabled={hasPending || proposal.stale}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  <span>
                    <L text="Я проверил сведения и содержание документа." />
                  </span>
                </label>
                <footer className="proposal-editor-actions">
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      canLeave() && run(async () => {
                        await api(
                          "/encounters/" +
                            encounterId +
                            "/proposals/" +
                            selected +
                            "/reject",
                          "POST",
                        );
                        await load();
                        notify("Вариант отклонён");
                      })
                    }
                  >
                    <L text="Отклонить" />
                  </button>
                  <button className="button" disabled={busy || proposal.stale || hasPending}>
                    <L text="Сохранить черновик" />
                  </button>
                  <button
                    type="button"
                    className="button primary"
                    disabled={busy || !reviewed || proposal.stale || hasPending}
                    onClick={(e) => {
                      const f = e.currentTarget.closest("form");
                      if (f?.reportValidity()) run(() => accept(true));
                    }}
                  >
                    <Printer size={16} />
                    <L text="Подтвердить и печатать" />
                  </button>
                </footer>
              </form>
            ) : (
              <div className="proposal-empty">
                <FileText size={34} />
                <h3>
                  {failed
                    ? tr("Не удалось загрузить варианты")
                    : rows.length
                      ? tr("Все варианты рассмотрены")
                      : tr("Готовим варианты…")}
                </h3>
                <p>
                  <L text="Сохранённые документы доступны в истории приёма. Отклонённый вариант можно вернуть." />
                </p>
                <button className="button" onClick={close}>
                  <L text="Закрыть" />
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}
