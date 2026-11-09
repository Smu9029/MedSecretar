export type Language = "ru" | "en";
export function languageChoice(value: unknown): Language {
  return value === "en" ? "en" : "ru";
}

/** Exact UI catalog lookup. Unknown strings and surrounding spaces are preserved. */
export function interfaceText(
  text: string,
  language: Language,
  catalog: Readonly<Record<string, string>>,
): string {
  if (language === "ru") return text;
  const key = text.trim();
  const translated = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
  return translated === undefined ? text : text.replace(key, () => translated);
}
