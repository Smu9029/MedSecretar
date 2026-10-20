export type SpeakerRole = "doctor" | "patient" | "unknown";
export type SpeakerAssignment = {
  role: SpeakerRole;
  evidence: string[];
  confirmed: boolean;
  origin: "model" | "manual" | "label";
};
export type SpeakerRoles = Record<string, SpeakerAssignment>;
export type RoleAnalysis = {
  speakers: SpeakerRoles;
  warning: string | null;
  model: string | null;
};

export const roleNames: Record<SpeakerRole, string> = {
  doctor: "Врач",
  patient: "Пациент",
  unknown: "Роль не определена",
};

export function transcriptSpeakers(
  transcript: string,
): { label: string; sample: string }[] {
  const speakers = new Map<string, string>();
  for (const line of transcript.split(/\r?\n/)) {
    const match = line.match(
      /^[ \t]*(Говорящий[ \t]+\d{1,4}|Speaker[ \t]+\d{1,4}|Врач|Doctor|Пациент|Patient)[ \t]*:[ \t]*(.*)$/i,
    );
    if (!match) continue;
    const raw = match[1].toLowerCase();
    const label = ["врач", "doctor"].includes(raw)
      ? "Врач"
      : ["пациент", "patient"].includes(raw)
        ? "Пациент"
        : `Говорящий ${Number(raw.split(/\s+/).at(-1))}`;
    if (!speakers.has(label)) speakers.set(label, match[2]);
  }
  return [...speakers].map(([label, sample]) => ({ label, sample }));
}

export function defaultRoles(transcript: string): SpeakerRoles {
  return Object.fromEntries(
    transcriptSpeakers(transcript).map(({ label }) => {
      const role =
        label === "Врач"
          ? "doctor"
          : label === "Пациент"
            ? "patient"
            : "unknown";
      return [
        label,
        {
          role,
          evidence: [],
          confirmed: role !== "unknown",
          origin: role !== "unknown" ? "label" : "manual",
        },
      ];
    }),
  );
}

export function sameRoles(a: SpeakerRoles, b: SpeakerRoles): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => {
    const left = a[key],
      right = b[key];
    return (
      left &&
      right &&
      left.role === right.role &&
      left.confirmed === right.confirmed &&
      left.origin === right.origin &&
      JSON.stringify(left.evidence) === JSON.stringify(right.evidence)
    );
  });
}
