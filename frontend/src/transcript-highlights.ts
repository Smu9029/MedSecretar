import type { Segment } from "./domain";
import type { MedicalLink } from "./medical";

export type TranscriptMark = {
  start: number;
  end: number;
  category: "medication" | "complaint";
  label: string;
};

// Until the annotation API is available, use only unique, verbatim backend citations.
// No keyword matching, inferred severity, or colouring of manually normalised facts.
export function transcriptMarks(
  segments: Segment[],
  link: MedicalLink | null,
): TranscriptMark[][] {
  const result: TranscriptMark[][] = segments.map(() => []);
  if (!link || link.stale) return result;
  const draft = link.preview ?? link.record?.confirmed ?? link.record?.draft;
  if (!draft) return result;
  for (const [field, category] of [
    ["medications", "medication"],
    ["complaints", "complaint"],
  ] as const) {
    for (const fact of draft[field] ?? []) {
      const quote = fact.source;
      if (!quote?.trim() || fact.edited) continue;
      const matches: { segment: number; start: number }[] = [];
      segments.forEach((segment, index) => {
        let start = segment.text.indexOf(quote);
        while (start >= 0) {
          matches.push({ segment: index, start });
          start = segment.text.indexOf(quote, start + 1);
        }
      });
      if (matches.length !== 1) continue;
      const { segment, start } = matches[0];
      const end = start + quote.length;
      if (result[segment].some((mark) => start < mark.end && end > mark.start))
        continue;
      result[segment].push({ start, end, category, label: field });
    }
  }
  return result.map((marks) => marks.sort((a, b) => a.start - b.start));
}
