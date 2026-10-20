import React, { useEffect, useRef, useState } from "react";
import { api, download } from "./api";
import PDFPreview, {
  type PDFOverlay,
  type PDFPreviewHandle,
} from "./PDFPreview";
type F = PDFOverlay & {
  semantic_key: string;
  font_size: number;
  max_length: number;
  required: boolean;
};
type Template = {
  schema_version: string;
  form_id: string;
  pdf_sha256: string;
  template_sha256: string;
  pages: { page: number; width: number; height: number; rotation: number }[];
  fields: F[];
  layout_reviewed: boolean;
  coverage: string;
};
type Proposal = {
  field_id: string;
  value: string | boolean;
  confidence: number;
  evidence: string[];
  model_id: string;
};
type Draft = {
  id: string;
  version: number;
  updated: string;
  template: Template;
  values: Record<string, string | boolean>;
  proposals: Record<string, Proposal>;
  reviewed: boolean;
};
export default function BlankFilling({
  formId,
  notify,
  onDirtyChange,
}: {
  formId: string;
  notify: (s: string, error?: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [active, setActive] = useState(""),
    [adding, setAdding] = useState(false),
    [preview, setPreview] = useState(false),
    [ready, setReady] = useState(false),
    [drafts, setDrafts] = useState<{ id: string; updated: string }[]>([]);
  const pdfPreview = useRef<PDFPreviewHandle>(null);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function load(id: string) {
    const d = await api<Draft>(`/form-drafts/${id}`);
    setDraft(d);
    setDirty(false);
    setActive("");
    setPreview(false);
  }
  async function create() {
    const d = await api<Draft>(`/library/${formId}/drafts`, "POST");
    setDraft(d);
    setDirty(false);
    setActive("");
    setPreview(false);
    setDrafts(await api(`/library/${formId}/drafts`));
  }
  useEffect(() => {
    let live = true;
    run(async () => {
      const list = await api<{ id: string; updated: string }[]>(
        `/library/${formId}/drafts`,
      );
      if (!live) return;
      setDrafts(list);
      if (list.length) await load(list[0].id);
      else await create();
    });
    return () => {
      live = false;
    };
  }, [formId]);
  function edit(
    fields: F[],
    values: Draft["values"] = draft!.values,
    layoutChanged = false,
  ) {
    setDraft({
      ...draft!,
      template: {
        ...draft!.template,
        fields,
        layout_reviewed: layoutChanged
          ? false
          : draft!.template.layout_reviewed,
      },
      values,
      reviewed: false,
    });
    setDirty(true);
    setPreview(false);
  }
  async function save(reviewed = false) {
    if (!draft) return;
    const d = await api<Draft>(`/form-drafts/${draft.id}`, "PUT", {
      expected_version: draft.version,
      fields: draft.template.fields.map(({ value, ...f }) => f),
      values: draft.values,
      layout_reviewed: draft.template.layout_reviewed,
      reviewed,
    });
    setDraft(d);
    setDirty(false);
    return d;
  }
  const field = draft?.template.fields.find((f) => f.id === active);
  if (!draft)
    return (
      <p role="status">
        {busy
          ? "Открываем редактор…"
          : "Не удалось открыть редактор. Закройте и откройте бланк ещё раз."}
      </p>
    );
  return (
    <div className="blank-filling">
      <div className="blank-editor-toolbar">
        <label>
          Черновик{" "}
          <select
            aria-label="Черновик бланка"
            value={draft.id}
            disabled={busy || dirty}
            onChange={(e) => run(() => load(e.target.value))}
          >
            {drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {new Date(d.updated).toLocaleString("ru")}
              </option>
            ))}
          </select>
        </label>
        <button disabled={busy || dirty} onClick={() => run(create)}>
          Новый черновик
        </button>
        <button
          className="button"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await save();
              notify("Черновик сохранён");
            })
          }
        >
          {dirty ? "Сохранить изменения" : "Сохранить черновик"}
        </button>
        <button disabled={busy || dirty} onClick={() => setPreview(!preview)}>
          {preview ? "Редактировать" : "Просмотреть PDF"}
        </button>
        <button
          disabled={busy || dirty}
          onClick={() =>
            run(async () => {
              await download(
                `/form-drafts/${draft.id}`,
                `editable-${draft.id}.json`,
              );
            })
          }
        >
          Скачать данные JSON
        </button>
      </div>
      <p className="blank-editor-intro">
        Добавьте поля в любые строки или ячейки бланка. Выберите поле на
        странице и уточните его размер. Области подписи, печати и заверения
        обозначайте как защищённые. Все введённые значения остаются
        редактируемыми в черновике.
      </p>
      <div className="blank-review-bar">
        <label>
          <input
            type="checkbox"
            checked={draft.template.layout_reviewed}
            disabled={busy}
            onChange={(e) => {
              setDraft({
                ...draft,
                template: {
                  ...draft.template,
                  layout_reviewed: e.target.checked,
                },
                reviewed: false,
              });
              setDirty(true);
            }}
          />{" "}
          Разметка и защищённые области проверены
        </label>
        <button
          className="button primary"
          disabled={busy || !draft.template.layout_reviewed}
          onClick={() =>
            run(async () => {
              await save(true);
              setPreview(true);
              notify("Заполнение проверено. PDF готов к печати");
            })
          }
        >
          Проверить и подготовить PDF
        </button>
        <button
          className="button"
          disabled={busy || dirty || !draft.reviewed}
          onClick={() =>
            run(async () => {
              await download(
                `/form-drafts/${draft.id}/pdf`,
                `filled-${formId}.pdf`,
              );
            })
          }
        >
          Скачать для печати
        </button>
      </div>
      {preview && draft.reviewed && (
        <button
          className="button"
          disabled={busy || dirty || !ready}
          onClick={() => pdfPreview.current?.print()}
        >
          Распечатать заполненный бланк
        </button>
      )}
      <div className="blank-editor-grid">
        <aside className="blank-field-panel">
          <fieldset disabled={busy}>
            <button
              className={"button " + (adding ? "primary" : "")}
              disabled={preview}
              onClick={() => setAdding(!adding)}
            >
              {adding ? "Отменить добавление" : "Добавить поле на страницу"}
            </button>
            {adding && (
              <p role="status">Нажмите на начало нужной строки на странице.</p>
            )}
            <label>
              Поля бланка
              <select
                aria-label="Поля бланка"
                value={active}
                onChange={(e) => setActive(e.target.value)}
              >
                <option value="">
                  Выберите поле ({draft.template.fields.length})
                </option>
                {draft.template.fields.map((f) => (
                  <option value={f.id} key={f.id}>
                    Стр. {f.page + 1} · {f.label}
                  </option>
                ))}
              </select>
            </label>
            {field && (
              <div className="blank-field-controls">
                <label>
                  Название поля
                  <input
                    aria-label="Название поля"
                    value={field.label}
                    maxLength={200}
                    onChange={(e) =>
                      edit(
                        draft.template.fields.map((f) =>
                          f.id === active ? { ...f, label: e.target.value } : f,
                        ),
                        draft.values,
                        true,
                      )
                    }
                  />
                </label>
                <label>
                  Тип поля
                  <select
                    aria-label="Тип поля"
                    value={field.kind}
                    onChange={(e) => {
                      const values = { ...draft.values };
                      delete values[active];
                      edit(
                        draft.template.fields.map((f) =>
                          f.id === active ? { ...f, kind: e.target.value } : f,
                        ),
                        values,
                        true,
                      );
                    }}
                  >
                    {[
                      ["text", "Текст"],
                      ["multiline", "Несколько строк"],
                      ["date", "Дата"],
                      ["number", "Число"],
                      ["checkbox", "Флажок"],
                      ["protected", "Защищённая область"],
                    ].map(([v, l]) => (
                      <option value={v} key={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Ключ для автозаполнения
                  <input
                    aria-label="Ключ для автозаполнения"
                    value={field.semantic_key}
                    placeholder="patient.full_name"
                    onChange={(e) =>
                      edit(
                        draft.template.fields.map((f) =>
                          f.id === active
                            ? { ...f, semantic_key: e.target.value }
                            : f,
                        ),
                        draft.values,
                        true,
                      )
                    }
                  />
                </label>
                {field.kind === "protected" ? (
                  <p>
                    Эта область не заполняется ни врачом в редакторе, ни ML.
                    Заверение выполняется отдельно.
                  </p>
                ) : (
                  <>
                    <label>
                      Значение
                      {field.kind === "checkbox" ? (
                        <input
                          aria-label="Значение поля"
                          type="checkbox"
                          checked={draft.values[active] === true}
                          onChange={(e) =>
                            edit(draft.template.fields, {
                              ...draft.values,
                              [active]: e.target.checked,
                            })
                          }
                        />
                      ) : field.kind === "multiline" ? (
                        <textarea
                          aria-label="Значение поля"
                          value={String(draft.values[active] ?? "")}
                          maxLength={field.max_length}
                          onChange={(e) =>
                            edit(draft.template.fields, {
                              ...draft.values,
                              [active]: e.target.value,
                            })
                          }
                        />
                      ) : (
                        <input
                          aria-label="Значение поля"
                          type={field.kind === "date" ? "date" : "text"}
                          inputMode={
                            field.kind === "number" ? "decimal" : "text"
                          }
                          value={String(draft.values[active] ?? "")}
                          maxLength={field.max_length}
                          onChange={(e) =>
                            edit(draft.template.fields, {
                              ...draft.values,
                              [active]: e.target.value,
                            })
                          }
                        />
                      )}
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) =>
                          edit(
                            draft.template.fields.map((f) =>
                              f.id === active
                                ? { ...f, required: e.target.checked }
                                : f,
                            ),
                            draft.values,
                            true,
                          )
                        }
                      />{" "}
                      Обязательное поле
                    </label>
                  </>
                )}
                <div className="blank-field-geometry">
                  {[
                    ["x", "Слева, %"],
                    ["y", "Сверху, %"],
                    ["width", "Ширина, %"],
                    ["height", "Высота, %"],
                  ].map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <input
                        aria-label={label}
                        type="number"
                        step="0.1"
                        min={key === "width" || key === "height" ? "0.1" : "0"}
                        max="100"
                        value={Number(
                          (field.box[key as keyof F["box"]] * 100).toFixed(2),
                        )}
                        onChange={(e) =>
                          edit(
                            draft.template.fields.map((f) =>
                              f.id === active
                                ? {
                                    ...f,
                                    box: {
                                      ...f.box,
                                      [key]: Number(e.target.value) / 100,
                                    },
                                  }
                                : f,
                            ),
                            draft.values,
                            true,
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
                <label>
                  Размер текста, pt
                  <input
                    aria-label="Размер текста"
                    type="number"
                    min="6"
                    max="20"
                    step="0.5"
                    value={field.font_size}
                    onChange={(e) =>
                      edit(
                        draft.template.fields.map((f) =>
                          f.id === active
                            ? { ...f, font_size: Number(e.target.value) }
                            : f,
                        ),
                        draft.values,
                        true,
                      )
                    }
                  />
                </label>
                <button
                  onClick={() => {
                    const values = { ...draft.values };
                    delete values[active];
                    edit(
                      draft.template.fields.filter((f) => f.id !== active),
                      values,
                      true,
                    );
                    setActive("");
                  }}
                >
                  Удалить поле
                </button>
              </div>
            )}
            {Object.values(draft.proposals).map((p) => (
              <div className="blank-proposal" key={p.field_id}>
                <b>
                  {
                    draft.template.fields.find((f) => f.id === p.field_id)
                      ?.label
                  }
                </b>
                <p>
                  {String(p.value)} · {Math.round(p.confidence * 100)}%
                </p>
                <small>
                  {p.model_id} · {p.evidence.join(", ")}
                </small>
                {["accept", "reject"].map((action) => (
                  <button
                    key={action}
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        setDraft(
                          await api(
                            `/form-drafts/${draft.id}/${action}`,
                            "POST",
                            {
                              expected_version: draft.version,
                              field_ids: [p.field_id],
                            },
                          ),
                        );
                      })
                    }
                  >
                    {action === "accept" ? "Принять" : "Отклонить"}
                  </button>
                ))}
              </div>
            ))}
            <p className="blank-save-status" aria-live="polite">
              {dirty
                ? "Есть несохранённые изменения"
                : draft.reviewed
                  ? "Проверено врачом"
                  : "Черновик сохранён"}
            </p>
          </fieldset>
        </aside>
        <div className="blank-page-panel">
          <PDFPreview
            ref={pdfPreview}
            url={
              preview
                ? `/workspace/api/form-drafts/${draft.id}/pdf?preview=true&v=${draft.version}`
                : `/workspace/api/library/${formId}/file`
            }
            onReady={setReady}
            documentLabel={
              preview
                ? draft.reviewed
                  ? "проверенное заполнение"
                  : "черновик"
                : "разметка полей"
            }
            overlays={
              preview
                ? undefined
                : draft.template.fields.map((f) => ({
                    ...f,
                    value: draft.values[f.id],
                  }))
            }
            selectedField={active}
            onSelectField={setActive}
            onAddField={
              !preview && adding && !busy
                ? (page, x, y) => {
                    const id = "f_" + crypto.randomUUID().replaceAll("-", "");
                    const f: F = {
                      id,
                      label: "Новое поле",
                      semantic_key: "",
                      page,
                      box: {
                        x: Math.min(x, 0.98),
                        y: Math.min(y, 0.96),
                        width: Math.min(0.32, 1 - Math.min(x, 0.98)),
                        height: 0.035,
                      },
                      kind: "text",
                      font_size: 10,
                      max_length: 1000,
                      required: false,
                    };
                    edit([...draft.template.fields, f], draft.values, true);
                    setActive(id);
                    setAdding(false);
                  }
                : undefined
            }
          />
        </div>
      </div>
    </div>
  );
}
