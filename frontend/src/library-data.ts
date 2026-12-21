import { api } from "./api";
export type Form = {
  id: string;
  code: string;
  title: string;
  short_title?: string;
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

let cached: Form[] | undefined;
let loadedAt = 0;
let pending: Promise<Form[]> | undefined;
const maxAge = 60_000;
export function cachedForms() {
  return Date.now() - loadedAt < maxAge ? cached : undefined;
}
export function loadForms(): Promise<Form[]> {
  const fresh = cachedForms();
  if (fresh) return Promise.resolve(fresh);
  if (!pending) {
    pending = api<Form[]>("/library")
      .then((forms) => {
        cached = forms;
        loadedAt = Date.now();
        return forms;
      })
      .finally(() => {
        pending = undefined;
      });
  }
  return pending;
}
