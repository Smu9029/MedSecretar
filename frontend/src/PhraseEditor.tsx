import { phraseBoundary } from "./phrase-boundary";
import { useEffect, useId, useRef, useState } from "react";
import type { Segment } from "./domain";
import { Check, Loader2, Plus, Trash2, X } from "./WorkspaceIcons";

/** Local drafts keep cancellation and failed saves from changing the conversation. */
export default function PhraseEditor({
  segment,
  previous,
  speakers,
  capacity,
  lang,
  onSave,
  onCancel,
  onRemove,
  onDirty,
}: {
  segment: Segment;
  previous?: Segment;
  speakers: string[];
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
  const list = useId();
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
    if (busy || parts.some((part) => !part.text.trim() || !part.speaker.trim()))
      return;
    setBusy(true);
    setError("");
    try {
      await onSave(
        parts.map((part) => ({ ...part, speaker: part.speaker.trim() })),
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
      <datalist id={list}>
        {Array.from(new Set(["Врач", "Пациент", ...speakers])).map(
          (speaker) => (
            <option key={speaker} value={speaker} />
          ),
        )}
      </datalist>
      {previous && !mergedPrevious && (
        <button
          type="button"
          className="button ghost phrase-merge"
          disabled={busy}
          onClick={() => {
            const first = parts[0];
            setParts([
              {
                speaker: previous.speaker,
                time: previous.time,
                text: previous.text.trimEnd() + " " + first.text.trimStart(),
              },
              ...parts.slice(1),
            ]);
            setMergedPrevious(true);
            focus.current = 0;
            requestAnimationFrame(() => fields.current[0]?.focus());
          }}
        >
          {t(
            "Объединить с предыдущей репликой",
            "Merge with previous utterance",
          )}
        </button>
      )}
      {mergedPrevious && (
        <p className="phrase-editor-hint">
          {t(
            "Реплики объединены. Проверьте говорящего перед сохранением.",
            "Utterances merged. Check the speaker before saving.",
          )}
        </p>
      )}
      {parts.map((part, index) => (
        <div className="phrase-editor-part" key={index}>
          {index > 0 && (
            <button
              type="button"
              className="button ghost phrase-merge"
              disabled={busy}
              onClick={() => merge(index)}
            >
              {t("Объединить с предыдущей", "Merge with previous")}
            </button>
          )}
          <label className="phrase-speaker">
            <span>
              {t("Говорящий", "Speaker")}
              {parts.length > 1 ? ` · ${index + 1}` : ""}
            </span>
            <input
              list={list}
              value={part.speaker}
              maxLength={100}
              disabled={busy}
              aria-label={
                t("Говорящий фразы ", "Speaker for phrase ") + (index + 1)
              }
              onChange={(event) =>
                setParts(
                  parts.map((item, i) =>
                    i === index
                      ? { ...item, speaker: event.target.value }
                      : item,
                  ),
                )
              }
            />
          </label>
          <textarea
            ref={(node) => {
              fields.current[index] = node;
            }}
            value={part.text}
            disabled={busy}
            aria-label={t("Текст фразы ", "Phrase text ") + (index + 1)}
            rows={Math.min(12, Math.max(3, Math.ceil(part.text.length / 65)))}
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
      ))}
      <p className="phrase-editor-hint">
        {t(
          "Поставьте курсор между фразами и нажмите «Разделить». Для каждой части можно выбрать своего говорящего.",
          "Place the cursor between phrases and choose Split. Each part can have its own speaker.",
        )}
      </p>
      {canSplit && boundary !== null && (
        <div className="phrase-split-preview" aria-live="polite">
          <span>{t("Граница разделения", "Split boundary")}</span>
          <p>
            {parts[cursor.index].text.slice(
              Math.max(0, boundary - 45),
              boundary,
            )}
            <strong aria-label={t("Здесь", "Here")}> | </strong>
            {parts[cursor.index].text.slice(boundary, boundary + 45)}
          </p>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="phrase-editor-actions">
        <button
          type="button"
          className="button ghost"
          onClick={onRemove}
          disabled={busy}
        >
          <Trash2 size={15} />
          {t("Удалить реплику", "Remove utterance")}
        </button>
        <button
          type="button"
          className="button ghost"
          onClick={split}
          disabled={!canSplit || busy}
        >
          <Plus size={15} />
          {t("Разделить", "Split")}
        </button>
        <span className="phrase-editor-spacer" />
        <button
          type="button"
          className="button ghost"
          disabled={busy}
          onClick={onCancel}
        >
          <X size={15} />
          {t("Отмена", "Cancel")}
        </button>
        <button
          type="button"
          className="button"
          disabled={
            busy ||
            parts.some((part) => !part.text.trim() || !part.speaker.trim())
          }
          onClick={() => void save()}
        >
          {busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
          {t("Сохранить", "Save")}
        </button>
      </div>
    </div>
  );
}
