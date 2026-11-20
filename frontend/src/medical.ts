import type { SpeakerRoles } from "./speakers";
export type Fact = {
  value: string;
  source: string;
  speaker: string;
  speaker_label: string | null;
  edited: boolean;
};
export const medicalFields = {
  complaints: "Жалобы",
  duration: "Длительность",
  temperature: "Температура",
  medications: "Препараты",
  anamnesis: "Анамнез",
} as const;
export type MedicalField = keyof typeof medicalFields;
export type Draft = Record<MedicalField, Fact[]>;
export type MedicalRecord = {
  id: number;
  version: number;
  transcript: string;
  speaker_roles: SpeakerRoles;
  draft: Draft;
  confirmed: Draft | null;
  status: "draft" | "confirmed";
  extraction_mode: string;
  extraction_model: string | null;
  extraction_warning: string | null;
  created_at: string;
};
export type MedicalLink = {
  preview?: Draft;
  input_version?: number;
  warning?: string;
  mode?: string;
  record: MedicalRecord | null;
  stale: boolean;
  card_fingerprint: string;
  source_refs?: {
    field: MedicalField;
    index: number;
    segment_id: string;
    quote: string;
    start: number;
    end: number;
    input_version: number;
  }[];
};
export type Features = {
  audio: boolean;
  diarization: boolean;
  diarization_status: string;
  llm: boolean;
  roles_model: boolean;
};
export type AsrResult = {
  request_id: string;
  input_version: number;
  warning: string | null;
  segments: AsrSegment[];
};

export type AsrSegment = {
  segment_id: string;
  raw_text: string;
  normalized_text: string;
  normalizations?: { old: string; new: string; source: string }[];
  speaker: string;
  start_ms: number;
  end_ms: number;
  clarifications: {
    start: number;
    end: number;
    quote: string;
    reason: string;
  }[];
};

export type AsrEdit = { segment_id: string; new: string; reason: string };

export function transcriptSegments(text: string) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const match = line.match(
        /^\s*(Говорящий\s+\d{1,4}|Speaker\s+\d{1,4}|Врач|Doctor|Пациент|Patient|Неизвестно|Unknown)\s*:\s*(.*)$/i,
      );
      return {
        speaker: match
          ? /^(Неизвестно|Unknown)$/i.test(match[1])
            ? "Неизвестно"
            : match[1]
          : "Неизвестно",
        text: match?.[2] || line.trim(),
        time: "",
      };
    });
}

export type SavedAsrResult = AsrResult & {
  stale: boolean;
  status: "confirmed" | "unreviewed";
  corrections: AsrEdit[];
  applied_input_version: number;
};
