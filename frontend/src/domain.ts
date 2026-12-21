export type Page =
  | "dashboard"
  | "patients"
  | "encounters"
  | "documents"
  | "library"
  | "settings"
  | "visit";
export type Patient = {
  id: string;
  name: string;
  birth_date: string;
  note: string;
  demo: number;
  encounters_count: number;
  document_details?: import("./PatientDocumentDetails").PatientDocDetails;
  provisional?: boolean;
  archived?: number;
  tracked?: number;
};
export type Visit = {
  id: string;
  patient_id: string;
  patient_name: string;
  title: string;
  date: string;
  status: string;
  scenario_id: string | null;
  demo: number;
  documents_count: number;
};
export type CardField = {
  value: string;
  status: string;
  source: number | null;
};
export type Segment = {
  speaker: string;
  text: string;
  time: string;
  segment_id?: string;
  start_ms?: number;
  end_ms?: number;
};
export type Doc = {
  id: string;
  encounter_id: string;
  title: string;
  type: string;
  version: number;
  status: string;
  created: string;
  patient_name?: string;
  snapshot?: any;
};
export type Encounter = {
  id: string;
  patient_id: string;
  patient: Patient;
  title: string;
  date: string;
  status: string;
  scenario_id: string | null;
  transcript: Segment[];
  input_version: number;
  card: Record<string, CardField>;
  notes: string;
  analysis: any;
  analysis_stale: boolean;
  attachments: any[];
  documents: Doc[];
};
export const FIELD_LABELS: Record<string, [string, string]> = {
  complaints: ["Жалобы", "Complaints"],
  duration: ["Длительность симптомов", "Symptom duration"],
  history: ["Анамнез", "Medical history"],
  allergies: ["Аллергии", "Allergies"],
  medications: ["Лекарства", "Medication"],
  research: ["Результаты исследований", "Test results"],
  temperature: ["Температура", "Temperature"],
};
export const TEMPLATES: Record<string, [string, string]> = {
  protocol: ["Протокол приёма", "Consultation record"],
  referral: ["Направление на исследование", "Test referral"],
  attendance: ["Справка о посещении", "Attendance confirmation"],
};
export const STATUS: Record<string, string> = {
  missing: "Не указано",
  mock: "Подготовленные данные",
  manual: "Введено вручную",
  confirmed: "Подтверждено",
  conflict: "Противоречие",
};
export const date = (
  s: string,
  locale = document.documentElement.lang === "en" ? "en-GB" : "ru-RU",
) =>
  new Date(s).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const initials = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

export function pageForHash(hash: string): Page {
  if (visitRoute(hash)) return "visit";
  if (hash === "#account") return "settings";
  switch (hash) {
    case "#patients":
      return "patients";
    case "#encounters":
      return "encounters";
    case "#documents":
      return "documents";
    case "#library":
      return "library";
    default:
      return "encounters";
  }
}

export function pathForPage(page: Page): string {
  if (page === "settings") return "/app#account";
  if (page === "dashboard" || page === "encounters" || page === "visit")
    return "/app";
  return `/app#${page}`;
}

export function visitRoute(hash: string): { id: string; fullText: boolean } | null {
  const match = /^#visit\/([^/]+)(\/text)?$/.exec(hash);
  if (!match) return null;
  try { return { id: decodeURIComponent(match[1]), fullText: Boolean(match[2]) }; }
  catch { return null; }
}
