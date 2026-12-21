import { usePopover } from "./ui";
import { useState } from "react";
import { Check, X } from "./WorkspaceIcons";

export type ReviewCandidate = { value: string | boolean; evidence: string[]; requires_shortening?: boolean; source_text?: string };

export default function ReviewHint({
  candidate, label, lang, disabled = false, accept, reject,
}: {
  candidate: ReviewCandidate;
  label: string;
  lang: string;
  disabled?: boolean;
  accept: () => void;
  reject: () => void;
}) {
  const [open, setOpen] = useState(false);
  const popover = usePopover<HTMLDivElement>(open, () => setOpen(false));
  const english = lang === "en";
  const prompt = english ? "Please verify" : "Проверьте значение";
  const apply = english ? "Accept suggestion" : "Принять подсказку";
  const discard = english ? "Reject suggestion" : "Отклонить подсказку";
  return (
    <div className={"review-hint" + (open ? " is-open" : "")}
      {...popover}>
      <button
        type="button"
        className="review-hint-mark"
        aria-label={prompt + ": " + label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >?</button>
      <div className="review-hint-text">
        <strong>{prompt}</strong>
        <span>{candidate.value === true ? (english ? "Select" : "Отметить") : String(candidate.source_text ?? candidate.value)}</span>
        {candidate.requires_shortening && <small>{english ? "Shorten before adding" : "Сократите текст перед внесением"}</small>}
        {open && candidate.evidence.length > 0 && (
          <small>{candidate.evidence.join(" · ")}</small>
        )}
      </div>
      <div className="review-hint-actions">
        <button className="review-accept" type="button" title={apply}
          aria-label={apply + ": " + label} disabled={disabled || candidate.requires_shortening} onClick={accept}>
          <Check size={17} aria-hidden="true" />
        </button>
        <button className="review-reject" type="button" title={discard}
          aria-label={discard + ": " + label} disabled={disabled} onClick={reject}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
