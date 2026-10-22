import React, { useEffect, useRef, useState } from "react";
import {
  Search,
  X,
  ArrowUpRight,
  FileText,
  Download,
  Printer,
  Heart,
  SlidersHorizontal,
  ArrowRight,
  BookOpen,
  ShieldCheck,
} from "./WorkspaceIcons";
import { api, download } from "./api";
import PDFPreview, { type PDFPreviewHandle } from "./PDFPreview";
import BlankFilling from "./BlankFilling";
type Form = {
  id: string;
  code: string;
  title: string;
  category: string;
  description: string;
  aliases: string[];
  status: string;
  status_label: string;
  order: string;
  source_url: string;
  source_name: string;
  pages: number;
  note: string;
  checked_at: string;
  source_pages: number[];
  region: string;
  scope: string;
  publisher_region?: string;
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[\s/\\–—-]+/g, "")
    .replaceAll("y", "у")
    .replaceAll("u", "у");
export default function Library({
  lang,
  notify,
}: {
  lang: string;
  notify: (s: string, error?: boolean) => void;
}) {
  const en = lang === "en";
  const t = (ru: string, eng: string) => (en ? eng : ru);
  const [forms, setForms] = useState<Form[]>([]),
    [loading, setLoading] = useState(true),
    [failed, setFailed] = useState(false);
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("Все бланки"),
    [region, setRegion] = useState("all"),
    [status, setStatus] = useState("all"),
    [favoritesOnly, setFavoritesOnly] = useState(false),
    [selected, setSelected] = useState<Form | null>(null);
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
  const [editing, setEditing] = useState(false);
  const [fillingDirty, setFillingDirty] = useState(false);
  function canLeaveEditor() {
    return (
      !fillingDirty ||
      window.confirm(
        "В бланке есть несохранённые изменения. Закрыть без сохранения?",
      )
    );
  }
  const dialog = useRef<HTMLDialogElement>(null),
    preview = useRef<PDFPreviewHandle>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    api<Form[]>("/library")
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
  const categories = ["Все бланки", ...new Set(forms.map((f) => f.category))];
  const regions = [...new Set(forms.map((f) => f.region))].sort((a, b) =>
    a.localeCompare(b, "ru"),
  );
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
      (category === "Все бланки" || category === f.category) &&
      (region === "all" || region === f.region) &&
      (status === "all" || f.status === status) &&
      (!favoritesOnly || favorites.includes(f.id)) &&
      tokens.every((v) =>
        normalize(
          [
            f.code,
            f.title,
            f.description,
            f.region,
            f.publisher_region,
            f.source_name,
            ...f.aliases,
          ].join(" "),
        ).includes(v),
      ),
  );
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
        <p>
          {t(
            "Найдите по названию, номеру, назначению или региону. Откройте и распечатайте.",
            "Search by title, form number, purpose or region. Preview and print.",
          )}
        </p>
      </div>
      <form
        className="library-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          input.current?.blur();
        }}
      >
        <label className="library-query">
          <span>
            {t("Какой документ нужен?", "Which document do you need?")}
          </span>
          <div>
            <Search size={19} />
            <input
              ref={input}
              aria-label={t("Поиск бланков", "Search blank forms")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(
                "Например, в лагерь или 079/у",
                "Try 079/у or a Russian form title",
              )}
            />
            {query && (
              <button
                type="button"
                className="icon-button"
                aria-label="Очистить поиск"
                onClick={() => {
                  setQuery("");
                  input.current?.focus();
                }}
              >
                <X size={17} />
              </button>
            )}
          </div>
        </label>
        <label className="library-version">
          <span>{t("Редакция", "Version")}</span>
          <select
            aria-label="Редакция бланка"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">{t("Все редакции", "All versions")}</option>
            <option value="verified">
              {t("Проверенный источник", "Checked source")}
            </option>
            <option value="reference">
              {t("Требует сверки", "Needs verification")}
            </option>
            <option value="archive">{t("Архивные", "Archived")}</option>
          </select>
        </label>
        <button
          className="library-search-submit"
          aria-label={t("Найти бланки", "Find forms")}
        >
          <Search size={23} />
          <span>{t("Найти", "Search")}</span>
        </button>
      </form>
      <div className="library-suggestions">
        <span>{t("Часто ищут", "Popular searches")}</span>
        {["В лагерь", "Санаторий", "Направление", "Согласие"].map((v) => (
          <button
            key={v}
            onClick={() => {
              setQuery(v);
              setCategory("Все бланки");
            }}
          >
            {v}
            <ArrowUpRight size={13} />
          </button>
        ))}
      </div>
      <div className="library-filterbar">
        <div className="library-categories">
          {categories.map((c) => (
            <button
              key={c}
              className={category === c ? "active" : ""}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <label className="library-mobile-category">
          <span>{t("Категория", "Category")}</span>
          <select
            aria-label={t("Категория бланка", "Form category")}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <button
          className={"library-favorites " + (favoritesOnly ? "active" : "")}
          aria-pressed={favoritesOnly}
          onClick={() => setFavoritesOnly(!favoritesOnly)}
        >
          <Heart size={17} fill={favoritesOnly ? "currentColor" : "none"} />
          {t("Избранное", "Favorites")}
        </button>
      </div>
      <div className="library-regionbar">
        <label className="library-region">
          <span>{t("Регион бланка", "Form region")}</span>
          <select
            aria-label={t("Регион бланка", "Form region")}
            value={region}
            onChange={(e) => setRegion(e.target.value)}
          >
            <option value="all">{t("Все регионы", "All regions")}</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <p>
          {t(
            "Регион показывает происхождение бланка. Локальные формы действуют по порядку указанного учреждения.",
            "Region identifies the form’s origin. Local forms follow the issuing institution’s procedures.",
          )}
        </p>
      </div>
      <div className="library-results">
        <span aria-live="polite">
          {loading
            ? t("Загружаем библиотеку…", "Loading library…")
            : `${filtered.length} ${t("бланков", "forms")}`}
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
          <h2>{t("Попробуйте другое название", "Try another title")}</h2>
          <p>
            {t(
              "Ищите по номеру формы или уберите фильтры.",
              "Search by form number or clear your filters.",
            )}
          </p>
          <button
            className="button"
            onClick={() => {
              setQuery("");
              setCategory("Все бланки");
              setRegion("all");
              setStatus("all");
              setFavoritesOnly(false);
            }}
          >
            {t("Сбросить фильтры", "Clear filters")}
          </button>
        </div>
      )}
      <div className="form-grid">
        {filtered.map((f) => (
          <article className="form-card" key={f.id}>
            <div className="form-cover">
              <button
                className="form-open"
                onClick={() => setSelected(f)}
                aria-label={"Открыть " + f.code + " " + f.title}
              >
                <img
                  src={"/workspace/api/library/" + f.id + "/preview"}
                  alt={"Пустой бланк " + f.code}
                  loading="lazy"
                />
                <span className="form-preview-label">
                  <BookOpen size={15} />
                  {t("Посмотреть бланк", "Preview form")}
                </span>
              </button>
              <span className="form-code">{f.code}</span>
              <button
                className={
                  "form-heart " + (favorites.includes(f.id) ? "saved" : "")
                }
                onClick={() => favorite(f.id)}
                aria-label={
                  (favorites.includes(f.id)
                    ? "Убрать из избранного "
                    : "В избранное ") + f.code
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
              <div className="form-meta">
                <span>{f.category}</span>
                <span>
                  {f.pages} {t("стр.", "pp.")}
                </span>
              </div>
              <div className="form-region">
                {f.region} ·{" "}
                {f.scope === "clinic"
                  ? t("Бланк учреждения", "Institution form")
                  : f.scope === "federal"
                    ? t("Федеральная форма", "Federal form")
                    : t("Общая подборка", "General collection")}
              </div>
              <button className="form-title" onClick={() => setSelected(f)}>
                {f.title}
              </button>
              <p>{f.description}</p>
              <div className="form-bottom">
                <span className={"form-status " + f.status}>
                  <i />
                  {f.status_label}
                </span>
                <button
                  className="icon-button"
                  onClick={() => save(f)}
                  aria-label={"Скачать " + f.code}
                >
                  <Download size={18} />
                </button>
                <button
                  className="form-print"
                  onClick={() => setSelected(f)}
                  aria-label={"Просмотр и печать " + f.code}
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
              "«Проверенный источник» означает сверку с указанной публикацией, а не автоматическую юридическую экспертизу всех изменений. Для защищённых и электронных документов обычная распечатка не заменяет установленный порядок выдачи.",
              "A checked source means comparison with the cited publication, not continuous legal monitoring. A printout does not replace prescribed issuance of protected or electronic documents.",
            )}
          </p>
        </details>
      )}
      {selected && (
        <dialog
          ref={dialog}
          className="modal wide form-modal"
          onCancel={(e) => {
            e.preventDefault();
            if (canLeaveEditor()) setSelected(null);
          }}
        >
          <header>
            <div>
              <span className="eyebrow">
                {selected.code} · {selected.pages} стр.
              </span>
              <h2>{selected.title}</h2>
            </div>
            <button
              className="icon-button"
              aria-label="Закрыть бланк"
              onClick={() => {
                if (canLeaveEditor()) setSelected(null);
              }}
            >
              <X size={22} />
            </button>
          </header>
          <div className="form-modal-actions">
            <span className={"form-status " + selected.status}>
              <i />
              {selected.status_label}
            </span>
            <button
              className="button"
              onClick={() => {
                if (!editing || canLeaveEditor()) {
                  setEditing(!editing);
                  setFillingDirty(false);
                }
              }}
            >
              {editing
                ? t("К пустому бланку", "Blank preview")
                : t("Заполнить бланк", "Fill form")}
            </button>
            {!editing && (
              <button className="button" onClick={() => save(selected)}>
                <Download size={16} />
                {t("Скачать PDF", "Download PDF")}
              </button>
            )}
            <button
              className="button primary"
              onClick={print}
              disabled={!previewReady || editing}
              hidden={editing}
            >
              <Printer size={16} />
              {t("Распечатать", "Print")}
            </button>
          </div>
          {editing ? (
            <BlankFilling
              formId={selected.id}
              notify={notify}
              onDirtyChange={setFillingDirty}
            />
          ) : (
            <PDFPreview
              ref={preview}
              onReady={setPreviewReady}
              url={"/workspace/api/library/" + selected.id + "/file"}
            />
          )}
          <details className="form-source">
            <summary>
              {t("Источник и редакция", "Source and version")}
              <ArrowUpRight size={15} />
            </summary>
            <p>
              {selected.region} · {selected.source_name}
              {selected.publisher_region &&
              selected.publisher_region !== selected.region
                ? ` · Место публикации: ${selected.publisher_region}`
                : ""}
              . {t("Проверка источника", "Source reviewed")}:{" "}
              {selected.checked_at.split("-").reverse().join(".")}.
            </p>
            <p>
              {selected.order}. {t("Страницы оригинала", "Original pages")}:{" "}
              {selected.source_pages.join(", ")}.
            </p>
            <p>{selected.note}</p>
            <a
              href={"/workspace/api/library/" + selected.id + "/original"}
              download
            >
              <Download size={14} />
              {t("Скачать исходный файл", "Download original source")}
            </a>
            <a href={selected.source_url} target="_blank" rel="noreferrer">
              {selected.source_name}
              <ArrowUpRight size={14} />
            </a>
          </details>
        </dialog>
      )}
    </section>
  );
}
