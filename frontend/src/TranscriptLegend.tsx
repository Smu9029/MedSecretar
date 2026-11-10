import { useId, useState } from "react";
import { ChevronRight } from "./WorkspaceIcons";

export type SemanticCategory = "medication" | "complaint" | "clarify" | "plan";
export function semanticDescription(
  category: SemanticCategory,
  english: boolean,
) {
  const values: Record<SemanticCategory, [string, string, string, string]> = {
    medication: [
      "Препараты",
      "Medication",
      "Упоминание препарата в исходной реплике. Дозировку и назначение необходимо сверить с контекстом.",
      "Medication mentioned in the original utterance. Check the context for dosage and prescription details.",
    ],
    complaint: [
      "Жалобы",
      "Complaints",
      "Жалобы и симптомы, выделенные разбором. Цвет обозначает тему, а не степень опасности.",
      "Complaints and symptoms identified in the analysis. The colour indicates the topic, not its severity.",
    ],
    clarify: [
      "Уточнить",
      "Clarify",
      "Неуточнённые сведения или противоречия, которые необходимо проверить врачу.",
      "Missing details or conflicting information for the doctor to review.",
    ],
    plan: [
      "План",
      "Plan",
      "Дальнейшие действия и рекомендации врача. Цвет не означает подтверждённый результат.",
      "Next steps and recommendations from the doctor. The colour does not indicate a confirmed outcome.",
    ],
  };
  const value = values[category];
  return { label: value[english ? 1 : 0], description: value[english ? 3 : 2] };
}

export function TranscriptLegend({
  english,
  selected,
  showDescription = true,
  onSelect,
  onOpenChange,
}: {
  english: boolean;
  selected: SemanticCategory | null;
  showDescription?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSelect: (category: SemanticCategory | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const categories: SemanticCategory[] = [
    "medication",
    "complaint",
    "clarify",
    "plan",
  ];
  return (
    <div className="transcript-legend" data-open={open}>
      <button
        className="transcript-legend-trigger"
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen(!open);
          onOpenChange?.(!open);
        }}
      >
        <span>
          {english ? "What do the colours mean?" : "Что означает цвет?"}
        </span>
        <span className="legend-palette" aria-hidden="true">
          {categories.map((category) => (
            <i className={"semantic-" + category} key={category} />
          ))}
        </span>
        <ChevronRight size={14} />
      </button>
      <div className="transcript-legend-reveal" inert={!open}>
        <div className="transcript-legend-inner" id={id}>
          {categories.map((category) => {
            const info = semanticDescription(category, english);
            return (
              <button
                type="button"
                className={"transcript-legend-category semantic-" + category}
                aria-pressed={selected === category}
                key={category}
                onClick={() =>
                  onSelect(selected === category ? null : category)
                }
              >
                <span className="legend-category-dot" aria-hidden="true" />
                <span>{info.label}</span>
              </button>
            );
          })}
          {selected && showDescription && (
            <p className="transcript-legend-description" role="status">
              {semanticDescription(selected, english).description}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
