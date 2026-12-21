import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { TEMPLATES, type Encounter } from "./domain";
import { loadForms, cachedForms, type Form } from "./library-data";
import { Dialog } from "./ui";
import { Check, Plus, Search, X } from "./WorkspaceIcons";
import {
  documentRank,
  suggestedVisitForms,
  type VisitFormDraft,
} from "./visit-document-search";

export type VisitDocumentChoice =
  | { type: "template"; template: string }
  | { type: "blank"; form: Form; draft?: VisitFormDraft };
type Blank = Extract<VisitDocumentChoice, { type: "blank" }>;
type Row = {
  id: string;
  title: string;
  meta: string;
  choice: VisitDocumentChoice;
};

export default function VisitDocumentPicker({
  encounter,
  lang,
  close,
  select,
  disabled,
}: {
  encounter: Encounter;
  lang: string;
  close: () => void;
  select: (choice: VisitDocumentChoice | Blank[]) => void;
  disabled: boolean;
}) {
  const t = (ru: string, en: string) => (lang === "en" ? en : ru);
  const [selection, setSelection] = useState<Blank[]>([]);
  const [query, setQuery] = useState("");
  const [forms, setForms] = useState<Form[]>(cachedForms() || []);
  const [drafts, setDrafts] = useState<VisitFormDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    Promise.allSettled([
      loadForms(),
      api<VisitFormDraft[]>(`/encounters/${encounter.id}/form-drafts`),
    ]).then(([catalog, saved]) => {
      if (cancelled) return;
      if (catalog.status === "fulfilled") setForms(catalog.value);
      if (saved.status === "fulfilled") setDrafts(saved.value);
      setLoadError(
        catalog.status === "rejected" || saved.status === "rejected",
      );
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [encounter.id, retry]);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query]);
  const text = useMemo(
    () => encounter.transcript.map((s) => s.text).join("\n"),
    [encounter.transcript],
  );
  const blankRow = (form: Form, draft?: VisitFormDraft): Row => ({
    id: draft?.id ?? form.id,
    title: form.short_title || form.title,
    meta: [
      form.code,
      draft &&
        (draft.reviewed ? t("Проверен", "Reviewed") : t("Черновик", "Draft")),
    ]
      .filter(Boolean)
      .join(" · "),
    choice: { type: "blank", form, draft },
  });
  const templates: Row[] = Object.entries(TEMPLATES).map(
    ([template, labels]) => ({
      id: template,
      title: t(...labels),
      meta: "",
      choice: { type: "template", template },
    }),
  );
  const highlighted = suggestedVisitForms(forms, text);
  const saved = drafts.flatMap((d) => {
    const f = forms.find((f) => f.id === d.form_id);
    return f ? [blankRow(f, d)] : [];
  });
  const hits = !query.trim()
    ? []
    : [
        ...templates,
        ...forms.map((f) =>
          blankRow(
            f,
            drafts.find((d) => d.form_id === f.id),
          ),
        ),
      ]
        .map(
          (r) =>
            [
              r,
              documentRank(
                query,
                r.title,
                r.choice.type === "blank" ? r.choice.form.code : "",
                r.choice.type === "blank"
                  ? [r.choice.form.title, ...r.choice.form.aliases]
                  : TEMPLATES[r.id],
              ),
            ] as const,
        )
        .filter(([, rank]) => rank > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([r]) => r);
  // Put generic templates mentioned in the conversation first without inventing an order.
  const hintedTemplates = templates.filter(
    (r) =>
      (r.id === "attendance" &&
        /(?:подтвержден[\p{L}\p{M}]* посещен|справк[\p{L}\p{M}]* о посещен)/iu.test(
          text,
        )) ||
      (r.id === "referral" &&
        /направлен[\p{L}\p{M}]* на исследован/iu.test(text)),
  );
  const savedIds = new Set(drafts.map((d) => d.form_id));
  const recommended = [
    ...highlighted
      .filter((form) => !savedIds.has(form.id))
      .map((form) => blankRow(form)),
    ...hintedTemplates,
  ];
  const restTemplates = templates.filter((row) => !recommended.includes(row));
  const popular = forms
    .filter((f) => !savedIds.has(f.id) && !highlighted.includes(f))
    .slice(0, 8)
    .map((f) => blankRow(f));
  function buttons() {
    return Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>(
        "[data-document-result]:enabled",
      ) ?? [],
    );
  }
  function toggle(blank: Blank) {
    setSelection((previous) => {
      const match = previous.find((item) => item.form.id === blank.form.id);
      if (!match) return [...previous, blank];
      if (match.draft?.id === blank.draft?.id)
        return previous.filter((item) => item !== match);
      return previous.map((item) => (item === match ? blank : item));
    });
  }
  const render = (rows: Row[]) =>
    rows.map((row) => {
      const blank = row.choice.type === "blank" ? row.choice : null;
      const selected =
        !!blank &&
        selection.some(
          (item) =>
            item.form.id === blank.form.id &&
            item.draft?.id === blank.draft?.id,
        );
      return (
        <div
          key={row.id}
          className="visit-document-row"
          data-selected={selected}
        >
          <button
            type="button"
            className="visit-document-result"
            data-document-result
            data-form-id={
              row.choice.type === "blank" ? row.choice.form.id : undefined
            }
            disabled={disabled || (!blank && selection.length > 0)}
            onClick={() =>
              blank && selection.length ? toggle(blank) : select(row.choice)
            }
            onKeyDown={(event) => {
              if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key))
                return;
              event.preventDefault();
              const all = buttons();
              const n = all.indexOf(event.currentTarget);
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? all.length - 1
                    : n + (event.key === "ArrowUp" ? -1 : 1);
              if (next < 0) input.current?.focus();
              else all[Math.min(next, all.length - 1)]?.focus();
            }}
          >
            <span>{row.title}</span>
            {row.meta && <small>{row.meta}</small>}
          </button>
          {blank && (
            <button
              type="button"
              className="visit-document-add"
              role="checkbox"
              aria-checked={selected}
              aria-label={row.title}
              disabled={disabled}
              title={
                selected
                  ? t("Снять выбор", "Deselect")
                  : t("Выбрать несколько", "Select multiple")
              }
              onClick={() => {
                toggle(blank);
                input.current?.select();
              }}
            >
              {selected ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <Plus size={16} aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      );
    });
  const label = t("Найти бланк или протокол", "Find a form or protocol");
  return (
    <Dialog
      aria-label={label}
      onDismiss={close}
      dismissDisabled={disabled}
      className="modal visit-document-picker"
    >
      <div className="visit-document-query">
        <Search size={18} aria-hidden="true" />
        <input
          ref={input}
          data-initial-focus
          type="text"
          role="searchbox"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          aria-label={t("Название или номер бланка", "Form name or number")}
          placeholder={t("Название или номер", "Name or number")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              buttons()[0]?.focus();
            }
            if (
              event.key === "Enter" &&
              query.trim() &&
              !/^(?:0\s*\/\s*78|078)\s*\/?\s*[уuy]$/iu.test(query.trim())
            ) {
              event.preventDefault();
              buttons()[0]?.click();
            }
          }}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={t("Закрыть", "Close")}
          aria-keyshortcuts="Escape"
          disabled={disabled}
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      <div className="visit-document-results" ref={list} aria-busy={loading}>
        {loadError && (
          <p className="visit-document-note" role="alert">
            {t("Не все бланки загрузились.", "Some forms could not be loaded.")}{" "}
            <button className="text-button" onClick={() => setRetry(retry + 1)}>
              {t("Повторить", "Retry")}
            </button>
          </p>
        )}
        {query.trim()
          ? hits.length
            ? render(hits)
            : !loadError && (
                <p className="visit-document-note" role="status">
                  {loading
                    ? t("Загрузка…", "Loading…")
                    : t("Ничего не найдено", "No matches")}
                </p>
              )
          : [saved, recommended, restTemplates, popular].map(
              (rows, index) =>
                rows.length > 0 && (
                  <section key={index}>{render(rows)}</section>
                ),
            )}
      </div>
      {!!selection.length && (
        <div className="visit-document-selection">
          <div className="visit-sheet-tabs">
            {selection.map((item) => (
              <button
                type="button"
                key={item.form.id}
                title={item.form.title}
                onClick={() => toggle(item)}
                disabled={disabled}
              >
                <span>
                  {item.form.code || item.form.short_title || item.form.title}
                </span>
                <X size={12} aria-hidden="true" />
              </button>
            ))}
          </div>
          <button
            type="button"
            className="visit-document-open"
            disabled={disabled}
            onClick={() => select(selection)}
          >
            {t("Открыть", "Open")} · {selection.length}
          </button>
        </div>
      )}
    </Dialog>
  );
}
