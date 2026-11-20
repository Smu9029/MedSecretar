import { L } from "./i18n";
import { tr } from "./i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Search,
  X,
  ArrowUpRight,
  Download,
  Printer,
  Heart,
  ShieldCheck,
} from "./WorkspaceIcons";
import { download } from "./api";
import PDFPreview, { type PDFPreviewHandle } from "./PDFPreview";
import BlankFilling from "./BlankFilling";
import { cachedForms, loadForms, type Form } from "./library-data";
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[\s/\\–—-]+/g, "")
    .replaceAll("y", "у")
    .replaceAll("u", "у");
function FormThumbnail({ form, eager }: { form: Form; eager: boolean }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const imageRef = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth) setReady(true);
  }, []);
  return (
    <>
      {!ready && !failed && (
        <span className="form-preview-placeholder" aria-hidden="true" />
      )}
      <img
        src={"/workspace/api/library/" + form.id + "/preview"}
        alt={tr("Пустой бланк ") + form.code}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        className={ready ? "is-ready" : ""}
        ref={imageRef}
        onLoad={() => setReady(true)}
        onError={() => setFailed(true)}
      />
    </>
  );
}
export default function Library({
  lang,
  notify,
}: {
  lang: string;
  notify: (s: string, error?: boolean) => void;
}) {
  const en = lang === "en";
  const t = (ru: string, eng: string) => (en ? eng : ru);
  const [forms, setForms] = useState<Form[]>(() => cachedForms() ?? []),
    [loading, setLoading] = useState(() => !cachedForms()),
    [failed, setFailed] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [tagFilters, setTagFilters] = useState<
    Partial<Record<"region" | "scope", string>>
  >({});
  const scopeLabel = (scope: string) =>
    scope === "clinic"
      ? t("Бланк учреждения", "Institution form")
      : scope === "federal"
        ? t("Федеральная форма", "Federal form")
        : t("Общая подборка", "General collection");
  function toggleTag(field: "region" | "scope", value: string) {
    setTagFilters((old) => ({
      ...old,
      [field]: old[field] === value ? undefined : value,
    }));
    setSearchOpen(false);
    setActiveSuggestion(-1);
  }
  const [query, setQuery] = useState(""),
    [selected, setSelected] = useState<Form | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const value = JSON.parse(
        localStorage.getItem("priem-form-favorites") || "[]",
      );
      return Array.isArray(value)
        ? value.filter((x) => typeof x === "string")
        : [];
    } catch {
      return [];
    }
  });
  const [previewReady, setPreviewReady] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  function closePreview() {
    if (closing || !canLeaveEditor()) return;
    if (
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.reducedMotion === "true"
    ) {
      setSelected(null);
      return;
    }
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      setSelected(null);
      setClosing(false);
    }, 160);
  }
  const [editing, setEditing] = useState(false);
  const [fillingDirty, setFillingDirty] = useState(false);
  function canLeaveEditor() {
    return (
      !fillingDirty ||
      window.confirm(
        tr("В бланке есть несохранённые изменения. Закрыть без сохранения?"),
      )
    );
  }
  const dialog = useRef<HTMLDialogElement>(null),
    preview = useRef<PDFPreviewHandle>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    loadForms()
      .then((v) => {
        if (live) {
          setForms(v);
          setFailed(false);
        }
      })
      .catch((e) => {
        if (live) {
          setFailed(true);
          notify(e.message, true);
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    setPreviewReady(false);
    setZoomed(false);
    setSourceOpen(false);
    setEditing(false);
    setFillingDirty(false);
    if (selected) dialog.current?.showModal();
  }, [selected]);
  function favorite(id: string) {
    setFavorites((old) => {
      const next = old.includes(id)
        ? old.filter((x) => x !== id)
        : [...old, id];
      localStorage.setItem("priem-form-favorites", JSON.stringify(next));
      return next;
    });
  }
  const checkedAt = forms
    .map((f) => f.checked_at)
    .sort()
    .at(-1);
  const checkedDate = checkedAt ? checkedAt.split("-").reverse().join(".") : "";
  const tokens = query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(normalize);
  const filtered = forms.filter(
    (f) =>
      (!favoritesOnly || favorites.includes(f.id)) &&
      (!tagFilters.region || f.region === tagFilters.region) &&
      (!tagFilters.scope || f.scope === tagFilters.scope) &&
      tokens.every((v) =>
        normalize(
          [
            f.code,
            f.title,
            tr(f.title),
            tr(f.category),
            tr(f.region),
            f.description,
            f.category,
            f.region,
            f.publisher_region,
            f.source_name,
            ...f.aliases,
          ].join(" "),
        ).includes(v),
      ),
  );
  const term = normalize(query.trim());
  const relevance = (form: Form) => {
    if (!term) return favorites.includes(form.id) ? 1 : 0;
    if (normalize(form.code).startsWith(term)) return 4;
    if (normalize(form.title).startsWith(term)) return 3;
    if (normalize(form.title).includes(term)) return 2;
    return 0;
  };
  const suggestions = [...filtered]
    .sort((a, b) => relevance(b) - relevance(a))
    .slice(0, 5);
  const showSuggestions = searchOpen && !loading && !failed;
  function openSuggestion(form: Form) {
    setSearchOpen(false);
    setActiveSuggestion(-1);
    setSelected(form);
  }
  function highlight(text: string) {
    const words = query.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return text;
    const pattern = words
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    const matcher = new RegExp(`(${pattern})`, "gi");
    return text
      .split(matcher)
      .map((part, index) =>
        index % 2 ? <mark key={index}>{part}</mark> : part,
      );
  }
  async function save(f: Form) {
    try {
      await download("/library/" + f.id + "/file", "blank-" + f.id + ".pdf");
    } catch (e: any) {
      notify(e.message, true);
    }
  }
  function print() {
    preview.current?.print();
  }
  return (
    <section className="form-library">
      <div className="library-heading">
        <h1>{t("Бланки", "Form library")}</h1>
        <div
          className="library-collection-switch"
          role="group"
          aria-label={t("Подборка бланков", "Form collection")}
        >
          <button
            type="button"
            aria-pressed={!favoritesOnly}
            onClick={() => setFavoritesOnly(false)}
          >
            {t("Все бланки", "All forms")}
          </button>
          <button
            type="button"
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly(true)}
          >
            <Heart size={16} aria-hidden="true" />
            {t("Избранное", "Favorites")}
          </button>
        </div>
      </div>
      <form
        className="library-search"
        role="search"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setSearchOpen(false);
            setActiveSuggestion(-1);
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (showSuggestions && suggestions[activeSuggestion]) {
            openSuggestion(suggestions[activeSuggestion]);
            return;
          }
          setSearchOpen(false);
          input.current?.blur();
        }}
      >
        <label className="library-query">
          <div>
            <Search size={19} />
            <input
              ref={input}
              role="combobox"
              autoComplete="off"
              aria-autocomplete="list"
              aria-expanded={showSuggestions}
              aria-controls={
                showSuggestions ? "library-search-options" : undefined
              }
              aria-activedescendant={
                showSuggestions &&
                activeSuggestion >= 0 &&
                suggestions[activeSuggestion]
                  ? `library-search-option-${activeSuggestion}`
                  : undefined
              }
              aria-label={t("Поиск бланков", "Search blank forms")}
              value={query}
              onFocus={() => setSearchOpen(true)}
              onClick={() => setSearchOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
                setActiveSuggestion(-1);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setSearchOpen(false);
                  setActiveSuggestion(-1);
                }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setSearchOpen(true);
                  setActiveSuggestion((old) => {
                    if (!suggestions.length) return -1;
                    if (event.key === "ArrowDown")
                      return (old + 1) % suggestions.length;
                    return old <= 0 ? suggestions.length - 1 : old - 1;
                  });
                }
              }}
              placeholder={t("Поиск бланков", "Search forms")}
            />
            {query && (
              <button
                type="button"
                className="icon-button"
                aria-label={tr("Очистить поиск")}
                onClick={() => {
                  setQuery("");
                  setSearchOpen(true);
                  setActiveSuggestion(-1);
                  input.current?.focus();
                }}
              >
                <X size={17} />
              </button>
            )}
          </div>
        </label>
        {showSuggestions && (
          <ul
            id="library-search-options"
            className="library-autocomplete"
            role="listbox"
            aria-label={t("Подсказки поиска", "Search suggestions")}
          >
            {suggestions.map((form, index) => (
              <li
                key={form.id}
                id={`library-search-option-${index}`}
                role="option"
                aria-selected={activeSuggestion === index}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveSuggestion(index)}
                onClick={() => openSuggestion(form)}
              >
                <Search size={16} aria-hidden="true" />
                <span>{highlight(tr(form.title))}</span>
                <small>{highlight(form.code)}</small>
              </li>
            ))}
            {!suggestions.length && (
              <li role="presentation" className="library-autocomplete-empty">
                {t("Ничего не найдено", "No results")}
              </li>
            )}
          </ul>
        )}
      </form>
      {(tagFilters.region || tagFilters.scope) && (
        <div
          className="library-active-filters"
          aria-label={t("Активные фильтры", "Active filters")}
        >
          {(["region", "scope"] as const).map((field) => {
            const value = tagFilters[field];
            if (!value) return null;
            const label = field === "region" ? tr(value) : scopeLabel(value);
            return (
              <button
                type="button"
                key={field}
                onClick={() => toggleTag(field, value)}
                aria-label={t("Снять фильтр: ", "Remove filter: ") + label}
              >
                {label}
                <X size={14} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
      <div className="library-results">
        <span aria-live="polite">
          {loading
            ? t("Загружаем библиотеку…", "Loading library…")
            : `${filtered.length} ${t(
                (
                  { one: "бланк", few: "бланка", many: "бланков" } as Record<
                    string,
                    string
                  >
                )[new Intl.PluralRules("ru").select(filtered.length)] ??
                  "бланков",
                filtered.length === 1 ? "form" : "forms",
              )}`}
        </span>
        <a
          href="/workspace/api/library/archive"
          className="text-button"
          download
        >
          <Download size={15} />
          {t("Скачать библиотеку", "Download library")}
        </a>
      </div>
      {failed && (
        <div className="library-empty">
          <h2>
            {t("Не удалось загрузить библиотеку", "Could not load the library")}
          </h2>
          <button onClick={() => location.reload()}>
            {t("Обновить страницу", "Reload page")}
          </button>
        </div>
      )}
      {!loading && !failed && !filtered.length && (
        <div className="library-empty">
          <Search size={30} />
          <h2>
            {favoritesOnly
              ? t("Нет избранных бланков", "No favorite forms")
              : t("Попробуйте другое название", "Try another title")}
          </h2>
          <p>
            {favoritesOnly
              ? t(
                  "Отметьте бланк сердечком в общей подборке или измените поиск.",
                  "Save a form using its heart in All forms, or change your search.",
                )
              : t(
                  "Попробуйте номер формы или другое название.",
                  "Try a form number or another title.",
                )}
          </p>
          <button
            className="button"
            onClick={() => {
              setQuery("");
              setFavoritesOnly(false);
              setTagFilters({});
            }}
          >
            {favoritesOnly
              ? t("Все бланки", "All forms")
              : t("Очистить поиск", "Clear search")}
          </button>
        </div>
      )}
      <div className="form-grid" aria-busy={loading}>
        {loading &&
          Array.from({ length: 6 }, (_, index) => (
            <div
              className="form-card form-card-skeleton"
              key={index}
              aria-hidden="true"
            >
              <div className="form-cover">
                <span className="form-preview-placeholder" />
              </div>
              <div className="form-info">
                <span />
                <span />
                <span />
              </div>
            </div>
          ))}
        {filtered.map((f, index) => (
          <article
            className="form-card form-card-arriving"
            key={f.id}
            style={{ animationDelay: `${Math.min(index, 5) * 35}ms` }}
          >
            <div className="form-cover">
              <button
                className="form-open"
                onClick={() => setSelected(f)}
                aria-label={tr("Открыть ") + f.code + " " + tr(f.title)}
              >
                <FormThumbnail form={f} eager={index < 3} />
              </button>
              <span className="form-code">{f.code}</span>
              <span className="form-pages">
                {f.pages} {t("стр.", "pp.")}
              </span>
              <button
                className={
                  "form-heart " + (favorites.includes(f.id) ? "saved" : "")
                }
                onClick={() => favorite(f.id)}
                aria-label={
                  (favorites.includes(f.id)
                    ? tr("Убрать из избранного ")
                    : tr("В избранное ")) + f.code
                }
                aria-pressed={favorites.includes(f.id)}
              >
                <Heart
                  size={18}
                  fill={favorites.includes(f.id) ? "currentColor" : "none"}
                />
              </button>
            </div>
            <div className="form-info">
              <button className="form-title" onClick={() => setSelected(f)}>
                {tr(f.title)}
              </button>
              <div className="form-region">
                <button
                  type="button"
                  className="form-tag"
                  aria-pressed={tagFilters.region === f.region}
                  onClick={() => toggleTag("region", f.region)}
                >
                  {tr(f.region)}
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  className="form-tag"
                  aria-pressed={tagFilters.scope === f.scope}
                  onClick={() => toggleTag("scope", f.scope)}
                >
                  {scopeLabel(f.scope)}
                </button>
              </div>
              <div className="form-bottom">
                <button
                  className="form-download"
                  onClick={() => save(f)}
                  aria-label={tr("Скачать ") + f.code}
                >
                  <Download size={18} />
                  {t("Скачать", "Download")}
                </button>
                <button
                  className="form-print"
                  onClick={() => setSelected(f)}
                  aria-label={tr("Просмотр и печать ") + f.code}
                >
                  <Printer size={16} />
                  {t("Печать", "Print")}
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {!loading && forms.length > 0 && (
        <details className="library-provenance">
          <summary>
            <ShieldCheck size={17} />
            {t(
              "Об источниках и составе библиотеки",
              "About the sources and library coverage",
            )}
          </summary>
          <p>
            {t(
              `В каталоге ${forms.length} пустых бланков и вариантов печати. Общая подборка дополнена формами медицинских организаций разных регионов. Источник, редакция и страницы оригинала доступны у каждого бланка. Последнее пополнение: ${checkedDate}.`,
              `This collection contains ${forms.length} blank forms and print variants, including forms from regional medical organizations. Each includes its source, version and original pages. Last updated: ${checkedDate}.`,
            )}
          </p>
          <p>
            {t(
              "Бланки сверяются с указанными публикациями; сведения о редакции и источнике доступны в просмотре. Для защищённых и электронных документов обычная распечатка не заменяет установленный порядок выдачи.",
              "Forms are compared with the cited publications; version and source details are available in the preview. A printout does not replace prescribed issuance of protected or electronic documents.",
            )}
          </p>
        </details>
      )}
      {selected && (
        <dialog
          ref={dialog}
          className={
            "modal wide form-modal document-viewer library-document-viewer" +
            (closing ? " is-closing" : "")
          }
          onCancel={(e) => {
            e.preventDefault();
            if (sourceOpen) setSourceOpen(false);
            else closePreview();
          }}
        >
          <header>
            <div>
              <span className="eyebrow">
                {selected.code} · {selected.pages} <L text=" стр." />
              </span>
              <h2>{tr(selected.title)}</h2>
            </div>
            <button
              className="icon-button"
              aria-label={tr("Закрыть бланк")}
              onClick={() => {
                closePreview();
              }}
            >
              <X size={22} />
            </button>
          </header>
          {!editing && (
            <div className="document-toolbar form-preview-meta">
              {selected.status !== "verified" && (
                <span className={"form-status " + selected.status}>
                  <i />
                  {tr(selected.status_label)}
                </span>
              )}
              <div className="form-source">
                <button
                  type="button"
                  className="text-button form-source-toggle"
                  aria-expanded={sourceOpen}
                  aria-controls="library-form-source"
                  onClick={() => setSourceOpen(!sourceOpen)}
                >
                  {t("Источник", "Source")}
                  <ArrowUpRight size={15} />
                </button>
                {sourceOpen && (
                  <div
                    className="form-source-content"
                    id="library-form-source"
                    role="region"
                    aria-label={t("Источник бланка", "Form source")}
                  >
                    <p>
                      {tr(selected.region)} · {selected.source_name}
                      {selected.publisher_region &&
                      selected.publisher_region !== selected.region
                        ? ` · ${tr("Место публикации:")} ${tr(selected.publisher_region)}`
                        : ""}
                      . {t("Проверка источника", "Source reviewed")}:{" "}
                      {selected.checked_at.split("-").reverse().join(".")}.
                    </p>
                    <p>
                      {selected.order}.{" "}
                      {t("Страницы оригинала", "Original pages")}:{" "}
                      {selected.source_pages.join(", ")}.
                    </p>
                    <p>{tr(selected.note)}</p>
                    <a
                      href={
                        "/workspace/api/library/" + selected.id + "/original"
                      }
                      download
                    >
                      <Download size={14} />
                      {t("Скачать исходный файл", "Download original source")}
                    </a>
                    <a
                      href={selected.source_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {selected.source_name}
                      <ArrowUpRight size={14} />
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}
          {editing ? (
            <div className="library-editor">
              <BlankFilling
                formId={selected.id}
                notify={notify}
                onDirtyChange={setFillingDirty}
                onFinish={closePreview}
              />
            </div>
          ) : (
            <PDFPreview
              ref={preview}
              fitPages
              zoomed={zoomed}
              onZoom={() => setZoomed(!zoomed)}
              onReady={setPreviewReady}
              url={"/workspace/api/library/" + selected.id + "/file"}
            />
          )}
          {!editing && (
            <div className="document-actions form-modal-actions">
              {!editing && (
                <button
                  type="button"
                  className="text-button document-zoom-toggle"
                  aria-pressed={zoomed}
                  disabled={!previewReady}
                  onClick={() => setZoomed(!zoomed)}
                >
                  {zoomed
                    ? t("Уместить лист", "Fit page")
                    : t("Увеличить", "Enlarge")}
                </button>
              )}
              <button
                className="button"
                aria-label={
                  editing
                    ? t("К пустому бланку", "Blank preview")
                    : t("Заполнить бланк", "Fill form")
                }
                onClick={() => {
                  if (!editing || canLeaveEditor()) {
                    setEditing(!editing);
                    setSourceOpen(false);
                    setZoomed(false);
                    setFillingDirty(false);
                  }
                }}
              >
                {editing
                  ? t("К бланку", "Blank preview")
                  : t("Заполнить", "Fill")}
              </button>
              {!editing && (
                <button
                  className="button primary"
                  aria-label={t("Скачать PDF", "Download PDF")}
                  onClick={() => save(selected)}
                >
                  <Download size={16} />
                  PDF
                </button>
              )}
              <button
                className="button"
                onClick={print}
                disabled={!previewReady || editing}
                hidden={editing}
              >
                <Printer size={16} />
                {t("Печать", "Print")}
              </button>
            </div>
          )}
        </dialog>
      )}
    </section>
  );
}
