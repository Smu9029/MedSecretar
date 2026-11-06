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
  record: MedicalRecord | null;
  stale: boolean;
  card_fingerprint: string;
};
export type Features = {
  audio: boolean;
  diarization: boolean;
  diarization_status: string;
  llm: boolean;
  roles_model: boolean;
};
export function transcriptSegments(text: string) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const match = line.match(
        /^\s*(Говорящий\s+\d{1,4}|Speaker\s+\d{1,4}|Врач|Doctor|Пациент|Patient|Неизвестно|Unknown)\s*:\s*(.*)$/i,
      );
      return {
        speaker:
          match && !/^(Неизвестно|Unknown)$/i.test(match[1])
            ? match[1]
            : "Говорящий 1",
        text: match?.[2] || line.trim(),
        time: "",
      };
    });
}
