import type { FormDraft, FormField } from "./form-editor";

type Value = string | boolean;
export type InlineEdits = Record<string, Value>;

function sameField(a?: FormField, b?: FormField) {
  return !!a && !!b && a.kind === b.kind && a.page === b.page &&
    a.label === b.label && a.semantic_key === b.semantic_key &&
    (["x", "y", "width", "height"] as const).every((k) => a.box[k] === b.box[k]);
}

export function reconcileInlineEdits(original: FormDraft, latest: FormDraft, edits: InlineEdits) {
  const unresolved: InlineEdits = {};
  const conflicts: string[] = [];
  const blocked: string[] = [];
  const previousFields = new Map(original.template.fields.map((f) => [f.id, f]));
  const newFields = new Map(latest.template.fields.map((f) => [f.id, f]));
  for (const [id, value] of Object.entries(edits)) {
    const next = newFields.get(id);
    if (!sameField(previousFields.get(id), next)) {
      unresolved[id] = value;
      blocked.push(next?.label ?? previousFields.get(id)?.label ?? id);
      continue;
    }
    const fallback = next?.kind === "checkbox" || next?.kind === "underline" ? false : "";
    const actual = latest.values[id] ?? fallback;
    if (actual === value) continue;
    unresolved[id] = value;
    if (latest.reviewed) blocked.push(next!.label);
    else if ((original.values[id] ?? fallback) !== actual) conflicts.push(next!.label);
  }
  return { edits: unresolved, conflicts, blocked };
}
