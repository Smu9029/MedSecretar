import type { Form } from "./library-data";

export type VisitFormDraft = {
  id: string;
  form_id: string;
  version: number;
  updated: string;
  reviewed: number;
};

export function normalizedDocumentSearch(s: string) {
  return s.toLocaleLowerCase().replaceAll("ё", "е").replace(/(\d[\s/–-]*)[uy](?=$|[\s/·-])/gu, "$1у").replace(/[\p{P}\p{S}\s]+/gu, " ").trim();
}

export function documentRank(query: string, title: string, code = "", aliases: string[] = []) {
  const q = normalizedDocumentSearch(query);
  if (!q) return 1;
  const compact = (value: string) => normalizedDocumentSearch(value).replaceAll(" ", "");
  const key = compact(code);
  if (key && key === compact(q)) return 120;
  if (key && key.startsWith(compact(q)) && /\d/.test(q)) return 105;
  const name = normalizedDocumentSearch(title);
  if (name === q) return 100;
  if (name.startsWith(q)) return 90;
  if (name.includes(q)) return 80;
  const other = [...aliases, code].map(normalizedDocumentSearch);
  if (other.some((x) => x.includes(q))) return 67;
  const words = q.split(" ");
  return words.every((w) => [name, ...other].some((s) => s.includes(w))) ? 50 : 0;
}

const HINTS: [string, RegExp][] = [
  ["079-2025", /(?:справк[\p{L}\p{M}]*[^.!?;]{0,36}лагер|(?:в|для) (?:детски[\p{L}\p{M}]* )?лагер)/iu],
  ["070-2025", /(?:справк[\p{L}\p{M}]*[^.!?;]{0,40}путевк|получ[\p{L}\p{M}]*[^.!?;]{0,28}путевк)/iu],
  ["072-2025", /санаторно[- ]курортн[\p{L}\p{M}]* карт/iu],
  ["057-2025", /направлен[\p{L}\p{M}]*[^.!?;]{0,38}(?:госпитализац|оказани[\p{L}\p{M}]* медицинск)/iu],
  ["legacy-027", /выписк[\p{L}\p{M}]*[^.!?;]{0,26}(?:из )?медицинск[\p{L}\p{M}]* карт/iu],
  ["legacy-095", /справк[\p{L}\p{M}]*[^.!?;]{0,30}(?:после болезн|пропуск.{0,5} занят)/iu],
];

export function suggestedVisitForms(forms: Form[], text: string) {
  const recent = text.slice(-30_000).toLocaleLowerCase().replaceAll("ё", "е");
  return HINTS.flatMap(([id, pattern]) => {
    const form = forms.find((f) => f.id === id);
    // Catalog suggestions are navigation hints only, not eligibility decisions.
    const clause = recent.split(/[.!?;\n]/u).find((part) =>
      !/(?:^|\s)(?:не|нет|без|отказался)(?:\s|$)/u.test(part) && pattern.test(part));
    const normalizedCode = normalizedDocumentSearch(form?.code || "").replaceAll(" ", "");
    const explicitCode = !!normalizedCode && recent.split(/[.!?;\n]/u).some((part) =>
      !/(?:^|\s)(?:не|нет|без|отказался)(?:\s|$)/u.test(part) &&
      normalizedDocumentSearch(part).replaceAll(" ", "").includes(normalizedCode));
    return form && (clause || explicitCode) ? [form] : [];
  });
}
