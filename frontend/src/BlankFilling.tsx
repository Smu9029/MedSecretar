import { L, tr } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { api, download } from "./api";
import {
  Plus,
  X,
  Check,
  ArrowRight,
  Download,
  Printer,
  Menu,
  Search,
  Settings,
  Loader2,
  Trash2,
} from "./WorkspaceIcons";
import PDFPreview, { type PDFPreviewHandle } from "./PDFPreview";
import {
  boxesOverlap,
  isManualField,
  isToggleField,
  toggleFormValue,
  upgradeFormTemplate,
  type FormDraft,
  type FormField,
  type FormTemplate,
} from "./form-editor";

export default function BlankFilling({
  formId,
  notify,
  onDirtyChange,
  onFinish,
}: {
  formId: string;
  notify: (text: string, error?: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
  onFinish: () => void;
}) {
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const current = useRef<FormDraft | null>(null);
  const serverVersion = useRef(0),
    generation = useRef(0),
    saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const live = useRef(true);
  const [dirty, setDirty] = useState(false),
    [saving, setSaving] = useState(false),
    [finishing, setFinishing] = useState(false);
  const [revision, setRevision] = useState(0),
    [error, setError] = useState("");
  const [active, setActive] = useState(""),
    [panel, setPanel] = useState(false),
    [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false),
    [moving, setMoving] = useState(false),
    [preview, setPreview] = useState(false),
    [ready, setReady] = useState(false);
  const [pageScale, setPageScale] = useState(1);
  const [entryMode, setEntryMode] = useState<"fields" | "layout">("fields");
  const [entryPage, setEntryPage] = useState(0);
  const entryFields = useRef<HTMLDivElement>(null);
  const [previewZoom, setPreviewZoom] = useState(false);
  const [fieldLimit, setFieldLimit] = useState(80);
  const [more, setMore] = useState(false),
    [drafts, setDrafts] = useState<{ id: string; updated: string }[]>([]);
  const pdf = useRef<PDFPreviewHandle>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function install(data: FormDraft, base?: FormTemplate) {
    const template = base
      ? upgradeFormTemplate(data.template, base)
      : data.template;
    const upgraded = template !== data.template;
    const next = {
      ...data,
      template,
      reviewed: upgraded ? false : data.reviewed,
    };
    current.current = next;
    serverVersion.current = data.version;
    generation.current++;
    setDraft(next);
    setDirty(upgraded);
    setRevision(generation.current);
    setActive("");
    setEntryPage(0);
    setSearch("");
    setPreview(false);
    setError("");
    setMore(false);
  }
  async function load(id: string) {
    const [data, base] = await Promise.all([
      api<FormDraft>(`/form-drafts/${id}`),
      api<FormTemplate>(`/library/${formId}/template`),
    ]);
    if (live.current) install(data, base);
  }
  async function create() {
    const data = await api<FormDraft>(`/library/${formId}/drafts`, "POST");
    if (live.current) {
      install(data);
      setDrafts(await api(`/library/${formId}/drafts`));
    }
  }
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await api<{ id: string; updated: string }[]>(
        `/library/${formId}/drafts`,
      );
      if (cancelled) return;
      setDrafts(list);
      if (list.length) await load(list[0].id);
      else await create();
    })().catch((e) => {
      if (!cancelled) setError(e.message);
    });
    return () => {
      cancelled = true;
    };
  }, [formId]);
  function edit(
    fields: FormField[],
    values = current.current!.values,
    layoutChanged = false,
  ) {
    const previous = current.current!;
    const next = {
      ...previous,
      template: {
        ...previous.template,
        fields,
        paper_metrics: layoutChanged ? undefined : previous.template.paper_metrics,
        layout_reviewed: layoutChanged
          ? false
          : previous.template.layout_reviewed,
      },
      values,
      reviewed: false,
    };
    current.current = next;
    generation.current++;
    setDraft(next);
    setDirty(true);
    setRevision(generation.current);
    setError("");
  }
  async function persist(reviewed = false) {
    const task = saveQueue.current.then(async () => {
      const snapshot = current.current;
      if (!snapshot) throw new Error("Бланк ещё открывается");
      const captured = generation.current;
      if (live.current) setSaving(true);
      try {
        const result = await api<FormDraft>(
          `/form-drafts/${snapshot.id}`,
          "PUT",
          {
            expected_version: serverVersion.current,
            fields: snapshot.template.fields.map(
              ({ value, ...field }) => field,
            ),
            values: snapshot.values,
            layout_reviewed: reviewed || snapshot.template.layout_reviewed,
            reviewed,
          },
        );
        serverVersion.current = result.version;
        if (!live.current) return result;
        if (captured === generation.current) {
          current.current = result;
          setDraft(result);
          setDirty(false);
        } else if (current.current) {
          current.current = { ...current.current, version: result.version };
          setDraft(current.current);
        }
        setError("");
        return result;
      } finally {
        if (live.current) setSaving(false);
      }
    });
    saveQueue.current = task.catch(() => {});
    return task;
  }
  useEffect(() => {
    if (!dirty || finishing) return;
    const timer = setTimeout(() => {
      persist().catch((e) => {
        if (live.current) setError(e.message);
      });
    }, 900);
    return () => clearTimeout(timer);
  }, [revision, dirty, finishing]);
  async function finish() {
    setFinishing(true);
    setError("");
    try {
      const missing = current.current?.template.fields.find(
        (f) =>
          f.required &&
          f.kind !== "protected" &&
          !current.current?.values[f.id],
      );
      if (missing) {
        setActive(missing.id);
        setPanel(true);
        if (entryMode === "fields") {
          setEntryPage(missing.page);
          setSearch("");
          requestAnimationFrame(() =>
            document.getElementById("entry-" + missing.id)?.focus(),
          );
        } else pdf.current?.focusField(missing.id);
        throw new Error("Заполните поле «" + missing.label + "»");
      }
      await persist(true);
      setReady(false);
      setPreview(true);
      setAdding(false);
      setMoving(false);
      setPanel(false);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setFinishing(false);
    }
  }
  function select(id: string) {
    setActive(id);
    pdf.current?.focusField(id);
  }
  const fields =
    draft?.template.fields.filter((f) => f.kind !== "protected") ?? [];
  const field = fields.find((f) => f.id === active);
  const proposals = Object.values(draft?.proposals ?? {});
  const searchedFields = fields.filter((f) =>
    (f.label + " " + (f.page + 1)).toLowerCase().includes(search.toLowerCase()),
  );
  useEffect(() => {
    if (panel && active && matchMedia("(max-width: 600px)").matches)
      document
        .getElementById("studio-field-value")
        ?.focus({ preventScroll: true });
  }, [panel, active]);
  if (!draft)
    return (
      <div className="form-studio-loading" role={error ? "alert" : "status"}>
        {error ? (
          <>
            <p>{tr(error)}</p>
            <button className="button" onClick={() => location.reload()}>
              <L text="Перезагрузить" />
            </button>
          </>
        ) : (
          <>
            <Loader2 className="spin" size={20} />
            <span>
              <L text="Открываем бланк…" />
            </span>
          </>
        )}
      </div>
    );
  const busy = finishing;
  return (
    <div
      className={
        "form-studio " +
        (preview ? "is-preview " : "") +
        (panel ? "has-panel " : "") +
        (!preview && entryMode === "fields" ? "is-entry" : "")
      }
    >
      <div className="form-studio-tools">
        {!preview && (
          <div
            className="studio-entry-tabs"
            aria-label={tr("Режим заполнения")}
          >
            <button
              type="button"
              aria-pressed={entryMode === "fields"}
              disabled={busy}
              onClick={() => {
                setEntryMode("fields");
                setAdding(false);
                setMoving(false);
              }}
            >
              {tr("Заполнение")}
            </button>
            <button
              type="button"
              aria-pressed={entryMode === "layout"}
              disabled={busy}
              onClick={() => setEntryMode("layout")}
            >
              {tr("Лист и разметка")}
            </button>
          </div>
        )}
        {!preview && entryMode === "layout" ? (
          <>
            <button
              type="button"
              aria-pressed={panel}
              aria-label={tr("Поля бланка")}
              className="studio-tool"
              onClick={() => setPanel(!panel)}
            >
              <Menu size={17} />
              <span>
                <L text="Поля" />
              </span>
              <small>{fields.length}</small>
            </button>
            <button
              type="button"
              className={"studio-tool " + (adding ? "is-active" : "")}
              aria-pressed={adding}
              aria-label={adding ? tr("Отменить") : tr("Добавить поле")}
              disabled={busy}
              onClick={() => {
                setAdding(!adding);
                setMoving(false);
              }}
            >
              <Plus size={17} />
              <span>{adding ? tr("Отменить") : tr("Добавить поле")}</span>
            </button>
            <button
              type="button"
              className={
                "studio-tool studio-layout " + (moving ? "is-active" : "")
              }
              aria-pressed={moving}
              aria-label={tr("Разметка")}
              disabled={busy}
              onClick={() => {
                setMoving(!moving);
                setAdding(false);
              }}
            >
              <Settings size={17} />
              <span>
                <L text="Разметка" />
              </span>
            </button>
          </>
        ) : preview ? (
          <button
            className="studio-tool"
            onClick={() => {
              setPreview(false);
              setReady(false);
            }}
          >
            <L text="← К заполнению" />
          </button>
        ) : null}
        {!preview && entryMode === "layout" && (
          <button
            type="button"
            className="studio-tool studio-scale"
            aria-label={
              tr("Масштаб бланка: ") + Math.round(pageScale * 100) + "%"
            }
            onClick={() =>
              setPageScale(
                pageScale === 1
                  ? 1.5
                  : pageScale === 1.5
                    ? 2
                    : pageScale === 2
                      ? 3
                      : 1,
              )
            }
          >
            {Math.round(pageScale * 100)}%
          </button>
        )}
        {preview && (
          <button
            type="button"
            className="studio-tool"
            onClick={() => setPreviewZoom(!previewZoom)}
          >
            {previewZoom ? tr("Уместить лист") : tr("Увеличить")}
          </button>
        )}
        <div className="studio-save-state" role="status">
          {saving ? (
            tr("Сохраняем…")
          ) : dirty ? (
            tr("Изменения")
          ) : (
            <>
              <Check size={13} />
              {draft.reviewed ? tr("Готово") : tr("Сохранено")}
            </>
          )}
        </div>
        <div className="studio-more-wrap">
          <button
            className="studio-tool studio-more"
            aria-label={tr("Другие действия с бланком")}
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            ···
          </button>
          {more && (
            <div className="studio-more-panel">
              <label>
                <L text="Сохранённые бланки" />
                <select
                  aria-label={tr("Сохранённые бланки")}
                  value={draft.id}
                  disabled={dirty || saving || busy}
                  onChange={(e) =>
                    load(e.target.value).catch((e) => setError(e.message))
                  }
                >
                  {drafts.map((d) => (
                    <option value={d.id} key={d.id}>
                      {new Date(d.updated).toLocaleString("ru")}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={dirty || saving || busy}
                onClick={() => create().catch((e) => setError(e.message))}
              >
                <L text="Новый бланк" />
              </button>
              <button
                disabled={dirty || saving || busy}
                onClick={() =>
                  download(
                    `/form-drafts/${draft.id}`,
                    `editable-${draft.id}.json`,
                  ).catch((e) => setError(e.message))
                }
              >
                <L text="Скачать данные" />
              </button>
            </div>
          )}
        </div>
      </div>
      {(adding || moving) && (
        <div className="studio-mode" role="status">
          {adding
            ? tr("Нажмите на нужное место в бланке")
            : tr("Передвиньте поле или потяните его угол")}
          <button
            aria-label={tr("Завершить разметку")}
            onClick={() => {
              setMoving(false);
              setAdding(false);
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div className="form-studio-body">
        {!preview && entryMode === "fields" && (
          <section
            className="studio-entry"
            aria-label={tr("Заполнение бланка")}
          >
            <div className="studio-entry-navigation">
              <label className="field">
                <span>{tr("Страница")}</span>
                <select
                  aria-label={tr("Страница")}
                  value={entryPage}
                  onChange={(event) => {
                    setEntryPage(Number(event.target.value));
                    setSearch("");
                    entryFields.current?.scrollTo(0, 0);
                  }}
                >
                  {draft.template.pages.map((page) => (
                    <option key={page.page} value={page.page}>
                      {page.page + 1} / {draft.template.pages.length}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{tr("Найти поле")}</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={tr("Название поля")}
                />
              </label>
            </div>
            <div className="studio-entry-fields" ref={entryFields}>
              <p className="studio-entry-hint">
                {tr(
                  "Заполните поля. Изменения сохраняются автоматически. Перед завершением проверьте готовый лист.",
                )}
              </p>
              {(search
                ? searchedFields
                : fields.filter((field) => field.page === entryPage)
              ).map((field) => (
                <label
                  className={
                    "field studio-entry-field " +
                    (isToggleField(field) ? "is-checkbox" : "")
                  }
                  key={field.id}
                >
                  <span>
                    {field.label}
                    {field.required ? " *" : ""}
                    {search ? (
                      <small>
                        {tr("Страница")} {field.page + 1}
                      </small>
                    ) : null}
                  </span>
                  {isToggleField(field) ? (
                    <input
                      id={"entry-" + field.id}
                      type="checkbox"
                      checked={draft.values[field.id] === true}
                      disabled={busy}
                      onChange={(event) =>
                        edit(current.current!.template.fields, {
                          ...current.current!.values,
                          ...toggleFormValue(current.current!.template.fields, field, event.target.checked),
                        })
                      }
                    />
                  ) : field.kind === "date" ? (
                    <input
                      id={"entry-" + field.id}
                      type="date"
                      value={String(draft.values[field.id] ?? "")}
                      disabled={busy}
                      onChange={(event) =>
                        edit(current.current!.template.fields, {
                          ...current.current!.values,
                          [field.id]: event.target.value,
                        })
                      }
                    />
                  ) : (
                    <textarea
                      id={"entry-" + field.id}
                      rows={2}
                      maxLength={field.max_length}
                      value={String(draft.values[field.id] ?? "")}
                      disabled={busy}
                      onChange={(event) =>
                        edit(current.current!.template.fields, {
                          ...current.current!.values,
                          [field.id]: event.target.value,
                        })
                      }
                    />
                  )}
                </label>
              ))}
              {!(
                search
                  ? searchedFields
                  : fields.filter((field) => field.page === entryPage)
              ).length && <p role="status">{tr("Поля не найдены")}</p>}
              {!search && (
                <div className="studio-entry-paging">
                  <button
                    type="button"
                    className="button"
                    disabled={entryPage === 0}
                    onClick={() => {
                      setEntryPage(entryPage - 1);
                      entryFields.current?.scrollTo(0, 0);
                    }}
                  >
                    {tr("Назад")}
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={entryPage >= draft.template.pages.length - 1}
                    onClick={() => {
                      setEntryPage(entryPage + 1);
                      entryFields.current?.scrollTo(0, 0);
                    }}
                  >
                    {tr("Следующая страница")}
                  </button>
                </div>
              )}
            </div>
          </section>
        )}
        {!preview && entryMode === "layout" && panel && (
          <aside
            className={
              "studio-fields " +
              (field ? "has-value " : "") +
              (search ? "is-searching" : "")
            }
            aria-label={tr("Поля бланка")}
          >
            <div className="studio-field-search">
              <Search size={15} />
              <input
                aria-label={tr("Найти поле")}
                placeholder={tr("Найти поле")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button
                aria-label={tr("Скрыть поля")}
                onClick={() => setPanel(false)}
              >
                <X size={16} />
              </button>
            </div>
            {field && (
              <div className="studio-field-value">
                <button
                  type="button"
                  className="studio-all-fields"
                  onClick={() => {
                    setActive("");
                    setSearch("");
                  }}
                >
                  <L text="Все поля" />
                </button>
                <label htmlFor="studio-field-value">{field.label}</label>
                {isToggleField(field) ? (
                  <input
                    id="studio-field-value"
                    aria-label={field.label}
                    type="checkbox"
                    disabled={busy}
                    checked={draft.values[field.id] === true}
                    onChange={(e) =>
                      edit(draft.template.fields, {
                        ...draft.values,
                        ...toggleFormValue(draft.template.fields, field, e.target.checked),
                      })
                    }
                  />
                ) : (
                  <textarea
                    id="studio-field-value"
                    aria-label={tr("Значение: ") + field.label}
                    value={String(draft.values[field.id] ?? "")}
                    disabled={busy}
                    onChange={(e) =>
                      edit(draft.template.fields, {
                        ...draft.values,
                        [field.id]: e.target.value,
                      })
                    }
                    maxLength={field.max_length}
                    rows={3}
                  />
                )}
                {(isManualField(field) || moving) && (
                  <details className="studio-field-options">
                    <summary>
                      <L text="Настроить поле" />
                    </summary>
                    <label>
                      <L text="Название" />
                      <input
                        value={field.label}
                        aria-label={tr("Название дополнительного поля")}
                        maxLength={200}
                        onChange={(e) =>
                          edit(
                            draft.template.fields.map((f) =>
                              f.id === field.id
                                ? { ...f, label: e.target.value }
                                : f,
                            ),
                            undefined,
                            true,
                          )
                        }
                      />
                    </label>
                    <label>
                      <L text="Размер текста" />
                      <input
                        type="number"
                        min={6}
                        max={20}
                        step={0.5}
                        value={field.font_size}
                        onChange={(e) =>
                          edit(
                            draft.template.fields.map((f) =>
                              f.id === field.id
                                ? {
                                    ...f,
                                    font_size: Math.min(
                                      20,
                                      Math.max(6, Number(e.target.value)),
                                    ),
                                  }
                                : f,
                            ),
                            undefined,
                            true,
                          )
                        }
                      />
                    </label>
                    <button
                      onClick={() => {
                        setMoving(true);
                        setPanel(false);
                      }}
                    >
                      <L text="Передвинуть / изменить размер" />
                    </button>
                    <button
                      onClick={() => {
                        const values = { ...draft.values };
                        delete values[field.id];
                        edit(
                          draft.template.fields.filter(
                            (f) => f.id !== field.id,
                          ),
                          values,
                          true,
                        );
                        setActive("");
                      }}
                    >
                      <Trash2 size={14} />
                      <L text="Удалить поле" />
                    </button>
                  </details>
                )}
              </div>
            )}
            <div className="studio-field-list">
              {searchedFields.slice(0, fieldLimit).map((f) => (
                <button
                  key={f.id}
                  className={active === f.id ? "is-active" : ""}
                  onClick={() => select(f.id)}
                >
                  <span>{f.label}</span>
                  <small>{f.page + 1}</small>
                  {draft.values[f.id] && <Check size={12} />}
                </button>
              ))}
              {searchedFields.length > fieldLimit && (
                <button onClick={() => setFieldLimit(fieldLimit + 80)}>
                  <L text="Показать ещё" />
                </button>
              )}
            </div>
            {proposals.length > 0 && (
              <details className="studio-proposals">
                <summary>
                  <L text="Предложения · " />
                  {proposals.length}
                </summary>
                {proposals.map((p) => (
                  <div key={p.field_id}>
                    <b>{fields.find((f) => f.id === p.field_id)?.label}</b>
                    <p>{String(p.value)}</p>
                    {["accept", "reject"].map((action) => (
                      <button
                        key={action}
                        disabled={dirty || saving || busy}
                        onClick={async () => {
                          try {
                            const data = await api<FormDraft>(
                              `/form-drafts/${draft.id}/${action}`,
                              "POST",
                              {
                                expected_version: serverVersion.current,
                                field_ids: [p.field_id],
                              },
                            );
                            install(data);
                          } catch (e: any) {
                            setError(e.message);
                          }
                        }}
                      >
                        {action === "accept" ? tr("Принять") : tr("Отклонить")}
                      </button>
                    ))}
                  </div>
                ))}
              </details>
            )}
          </aside>
        )}
        {(preview || entryMode === "layout") && (
          <PDFPreview
            ref={pdf}
            fitPages
            paperMetrics={draft.template.paper_metrics}
            zoomed={preview ? previewZoom : true}
            onZoom={preview ? () => setPreviewZoom(!previewZoom) : undefined}
            pageScale={pageScale}
            onReady={setReady}
            url={
              preview
                ? `/workspace/api/form-drafts/${draft.id}/pdf?preview=true&v=${draft.version}`
                : `/workspace/api/library/${formId}/file`
            }
            documentLabel={preview ? tr("заполненный бланк") : tr("бланк")}
            overlays={
              preview
                ? undefined
                : draft.template.fields.map((f) => ({
                    ...f,
                    value: draft.values[f.id],
                  }))
            }
            selectedField={active}
            onSelectField={(id) => {
              setActive(id);
              if (matchMedia("(max-width:600px)").matches) setPanel(true);
            }}
            editFields={!preview}
            fieldsDisabled={busy}
            layoutMode={moving}
            onChangeFieldValue={(id, value) => {
              const { template, values } = current.current!;
              const field = template.fields.find((item) => item.id === id);
              const updates = field && typeof value === "boolean"
                ? toggleFormValue(template.fields, field, value)
                : { [id]: value };
              edit(template.fields, { ...values, ...updates });
            }}
            onChangeFieldBox={(id, box) => {
              const d = current.current!;
              const f = d.template.fields.find((f) => f.id === id);
              if (!f || (!isManualField(f) && !moving)) return;
              if (
                d.template.fields.some(
                  (p) =>
                    p.kind === "protected" &&
                    p.page === f.page &&
                    boxesOverlap(p.box, box),
                )
              )
                return;
              edit(
                d.template.fields.map((f) => (f.id === id ? { ...f, box } : f)),
                d.values,
                true,
              );
            }}
            onAddField={
              !preview && adding && !busy
                ? (page, x, y) => {
                    const f: FormField = {
                      id: "f_" + crypto.randomUUID().replaceAll("-", ""),
                      label: tr("Дополнительное поле"),
                      semantic_key: "",
                      page,
                      box: {
                        x: Math.min(x, 0.75),
                        y: Math.min(y, 0.97),
                        width: 0.24,
                        height: 0.025,
                      },
                      kind: "text",
                      font_size: 9,
                      max_length: 1000,
                      required: false,
                    };
                    if (
                      draft.template.fields.some(
                        (p) =>
                          p.kind === "protected" &&
                          p.page === page &&
                          boxesOverlap(p.box, f.box),
                      )
                    ) {
                      notify("Выберите свободную строку", true);
                      return;
                    }
                    edit([...draft.template.fields, f], undefined, true);
                    setActive(f.id);
                    setAdding(false);
                    setPanel(true);
                  }
                : undefined
            }
          />
        )}
      </div>
      {error && (
        <div className="studio-error" role="alert">
          <span>{tr(error)}</span>
          <button onClick={() => persist().catch((e) => setError(e.message))}>
            <L text="Повторить" />
          </button>
        </div>
      )}
      <footer className="form-studio-finish">
        <div className="studio-secondary-actions">
          {preview ? (
            <>
              <button
                className="button"
                disabled={!ready || dirty}
                onClick={() =>
                  download(
                    `/form-drafts/${draft.id}/pdf`,
                    `filled-${formId}.pdf`,
                  ).catch((e) => setError(e.message))
                }
              >
                <Download size={16} />
                PDF
              </button>
              <button
                className="button"
                disabled={!ready || dirty}
                onClick={() => pdf.current?.print()}
              >
                <Printer size={16} />
                <L text="Печать" />
              </button>
            </>
          ) : (
            <button
              className="text-button"
              disabled={!dirty || saving || busy}
              onClick={() => persist().catch((e) => setError(e.message))}
            >
              {saving ? tr("Сохраняем…") : tr("Сохранить")}
            </button>
          )}
        </div>
        <button
          className="button primary studio-complete"
          disabled={busy || ((preview || entryMode === "layout") && !ready)}
          onClick={preview ? onFinish : finish}
        >
          {finishing ? (
            <Loader2 size={16} className="spin" />
          ) : preview ? (
            <Check size={17} />
          ) : null}
          {preview ? tr("Готово") : tr("Проверить лист")}
          {!preview && !finishing && <ArrowRight size={17} />}
        </button>
      </footer>
    </div>
  );
}
