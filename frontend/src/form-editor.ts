import type { PDFOverlay } from "./PDFPreview";
export type FormField = PDFOverlay & {
  semantic_key: string;
  font_size: number;
  max_length: number;
  required: boolean;
};
export function isToggleField(field: {kind: string}) {
  return field.kind === "checkbox" || field.kind === "underline";
}

function sexChoice(field: FormField) {
  return field.kind === "checkbox" &&
    /^(?:(?:8\.[12]\. )?(?:Мужской|Женский)(?: пол)?$|Пол: (?:мужской|женский|неизвестен)$|Отметка: (?:жен,|муж\.))/.test(field.label);
}

export function toggleFormValue(fields: FormField[], field: FormField, checked: boolean) {
  const values: Record<string, boolean> = { [field.id]: checked };
  if (checked && sexChoice(field)) {
    for (const other of fields)
      if (other.id !== field.id && sexChoice(other)) values[other.id] = false;
  }
  if (checked && field.kind === "underline") {
    const group = field.id.replace(/_\d+$/, "_");
    for (const other of fields) {
      if (other.id !== field.id && other.kind === "underline" && other.id.replace(/_\d+$/, "_") === group)
        values[other.id] = false;
    }
  }
  return values;
}

export type FormTemplate = {
  schema_version: string;
  form_id: string;
  pdf_sha256: string;
  template_sha256: string;
  layout_revision?: number;
  paper_metrics?: Record<string, import("./PaperFieldInk").PaperMetric>;
  pages: { page: number; width: number; height: number; rotation: number }[];
  fields: FormField[];
  layout_reviewed: boolean;
  coverage: string;
};
export type FormDraft = {
  signer?: "patient" | "representative";
  id: string;
  version: number;
  updated: string;
  template: FormTemplate;
  values: Record<string, string | boolean>;
  proposals: Record<
    string,
    {
      field_id: string;
      value: string | boolean;
      confidence: number;
      evidence: string[];
      model_id: string;
      requires_shortening?: boolean;
      source_text?: string;
      review_group?: string[];
    }
  >;
  reviewed: boolean;
};
export type FieldBox = PDFOverlay["box"];
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
export function adjustFieldBox(
  box: FieldBox,
  dx: number,
  dy: number,
  resize = false,
): FieldBox {
  if (resize)
    return {
      ...box,
      width: clamp(box.width + dx, 0.015, 1 - box.x),
      height: clamp(box.height + dy, 0.012, 1 - box.y),
    };
  return {
    ...box,
    x: clamp(box.x + dx, 0, 1 - box.width),
    y: clamp(box.y + dy, 0, 1 - box.height),
  };
}
export function boxesOverlap(a: FieldBox, b: FieldBox) {
  return (
    Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) + 1e-8 &&
    Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y) + 1e-8
  );
}
export function isManualField(field: PDFOverlay) {
  return field.id.startsWith("f_");
}
export function upgradeFormTemplate(
  current: FormTemplate,
  base: FormTemplate,
): FormTemplate {
  if (
    current.pdf_sha256 !== base.pdf_sha256 ||
    !base.layout_revision ||
    (current.layout_revision ?? 0) >= base.layout_revision
  )
    return current;
  const existing = new Set(current.fields.map((field) => field.id));
  const additions = base.fields.filter(
    (field) =>
      !existing.has(field.id) &&
      (field.kind === "protected" ||
        !current.fields.some(
          (other) =>
            other.page === field.page &&
            other.kind !== "protected" &&
            boxesOverlap(other.box, field.box),
        )),
  );
  return {
    ...current,
    fields: [...current.fields, ...additions],
    layout_revision: base.layout_revision,
    layout_reviewed: false,
    coverage: "preset_upgrade",
  };
}
