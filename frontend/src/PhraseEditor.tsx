import { phraseBoundary } from "./phrase-boundary";
import { useEffect, useRef, useState } from "react";
import type { Segment } from "./domain";
import {
  Check,
  Loader2,
  Merge,
  Scissors,
  Trash2,
  X,
} from "./WorkspaceIcons";

/** Local drafts keep cancellation and failed saves from changing the conversation. */
export default function PhraseEditor({
  segment,
  previous,
  capacity,
  lang,
  onSave,
  onCancel,
  onRemove,
  onDirty,
}: {
  segment: Segment;
  previous?: Segment;
  capacity: number;
  lang: string;
  onSave: (parts: Segment[], mergePrevious?: boolean) => Promise<void>;
  onCancel: () => void;
  onRemove: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const [parts, setParts] = useState([segment]);
  const [mergedPrevious, setMergedPrevious] = useState(false);
  const [cursor, setCursor] = useState({ index: 0, offset: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fields = useRef<(HTMLTextAreaElement | null)[]>([]);
  const focus = useRef<number | null>(0);
  useEffect(() => {
    onDirty(true);
    return () => onDirty(false);
  }, [onDirty]);
  useEffect(() => {
    if (focus.current === null) return;
    const field = fields.current[focus.current];
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(0, 0);
    focus.current = null;
  }, [parts.length]);
  const boundary = phraseBoundary(
    parts[cursor.index]?.text || "",
    cursor.offset,
  );
  const canSplit =
    boundary !== null &&
    parts.length < capacity + (mergedPrevious ? 1 : 0) &&
    Boolean(parts[cursor.index]?.text.slice(0, cursor.offset).trim()) &&
    Boolean(parts[cursor.index]?.text.slice(cursor.offset).trim());
  function split() {
    if (!canSplit || busy) return;
    const part = parts[cursor.index];
    const cut = boundary!;
    // No synthetic timing or duplicated source IDs for manually separated text.
    const left: Segment = {
      speaker: part.speaker,
      text: part.text.slice(0, cut).trimEnd(),
      time: part.time,
    };
    const right: Segment = {
      speaker: part.speaker,
      text: part.text.slice(cut).trimStart(),
      time: "",
    };
    focus.current = cursor.index + 1;
    setParts(
      parts.flatMap((item, i) => (i === cursor.index ? [left, right] : [item])),
    );
    setCursor({ index: cursor.index + 1, offset: 0 });
  }
  function merge(index: number) {
    if (busy || index === 0) return;
    const before = parts[index - 1],
      after = parts[index];
    const merged: Segment = {
      speaker: before.speaker,
      time: before.time,
      text: before.text.trimEnd() + " " + after.text.trimStart(),
    };
    focus.current = index - 1;
    setParts(
      parts.flatMap((part, i) =>
        i === index - 1 ? [merged] : i === index ? [] : [part],
      ),
    );
    setCursor({ index: index - 1, offset: before.text.length });
  }
  async function save() {
    if (busy || parts.some((part) => !part.text.trim()))
      return;
    setBusy(true);
    setError("");
    try {
      await onSave(
        parts,
        mergedPrevious,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }
  return (
    <div
      className="phrase-editor"
      aria-label={t("Редактирование реплики", "Edit utterance")}
      aria-busy={busy}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          void save();
        }
        if (event.key === "Escape" && !busy) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      {parts.map((part, index) => {
        const mergeLabel =
          index === 0
            ? t(
                "Объединить с предыдущей репликой",
                "Merge with previous utterance",
              )
            : t("Объединить с предыдущей", "Merge with previous");
        return (
          <div className="phrase-editor-part" key={index}>
            <div className="phrase-editor-meta">
              {(index > 0 || (previous && !mergedPrevious)) && (
                <button
                  type="button"
                  className="phrase-tool"
                  aria-label={mergeLabel}
                  title={mergeLabel}
                  disabled={busy}
                  onClick={() => {
                    if (index > 0) {
                      merge(index);
                      return;
                    }
                    if (!previous) return;
                    const first = parts[0];
                    setParts([
                      {
                        speaker: previous.speaker,
                        time: previous.time,
                        text:
                          previous.text.trimEnd() +
                          " " +
                          first.text.trimStart(),
                      },
                      ...parts.slice(1),
                    ]);
                    setMergedPrevious(true);
                    requestAnimationFrame(() =>
                      fields.current[0]?.focus({ preventScroll: true }),
                    );
                  }}
                >
                  <Merge size={15} />
                </button>
              )}
            </div>
            <textarea
              ref={(node) => {
                fields.current[index] = node;
              }}
              value={part.text}
              disabled={busy}
              aria-label={t("Текст фразы ", "Phrase text ") + (index + 1)}
              rows={1}
              maxLength={20000}
              onSelect={(event) =>
                setCursor({ index, offset: event.currentTarget.selectionStart })
              }
              onChange={(event) =>
                setParts(
                  parts.map((item, i) =>
                    i === index ? { ...item, text: event.target.value } : item,
                  ),
                )
              }
            />
          </div>
        );
      })}
      {error && <p role="alert">{error}</p>}
      <div className="phrase-editor-actions">
        <button
          type="button"
          className="phrase-tool phrase-tool-danger"
          aria-label={t("Удалить реплику", "Remove utterance")}
          title={t("Удалить реплику", "Remove utterance")}
          onClick={onRemove}
          disabled={busy}
        >
          <Trash2 size={15} />
        </button>
        <button
          type="button"
          className="phrase-tool"
          aria-label={t("Разделить", "Split")}
          title={t("Разделить", "Split")}
          onClick={split}
          disabled={!canSplit || busy}
        >
          <Scissors size={15} />
        </button>
        <button
          type="button"
          className="phrase-tool"
          aria-label={t("Отмена", "Cancel")}
          title={t("Отмена", "Cancel")}
          disabled={busy}
          onClick={onCancel}
        >
          <X size={15} />
        </button>
        <button
          type="button"
          className="phrase-tool phrase-tool-save"
          aria-label={t("Сохранить", "Save")}
          title={t("Сохранить", "Save")}
          disabled={
            busy ||
            parts.some((part) => !part.text.trim())
          }
          onClick={() => void save()}
        >
          {busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
        </button>
      </div>
    </div>
  );
}
