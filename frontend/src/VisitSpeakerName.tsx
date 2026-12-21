import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { caretAtPoint, textOffset } from "./inline-caret";

export default function VisitSpeakerName({
  name,
  label,
  disabled,
  onRename,
  onDirty,
}: {
  name: string;
  label: string;
  disabled: boolean;
  onRename: (next: string) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const offset = useRef(0);
  const restoreFocus = useRef(false);
  const dirty = useRef(false);
  useEffect(() => () => {
    if (dirty.current) onDirty(false);
  }, [onDirty]);
  const editing = draft !== null;
  useLayoutEffect(() => {
    if (editing) {
      const field = inputRef.current;
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(offset.current, offset.current);
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      buttonRef.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  function finish(value?: string, keyboard = false) {
    restoreFocus.current = keyboard;
    const next = value?.trim().slice(0, 100);
    if (!disabled && next && next !== name) onRename(next);
    dirty.current = false;
    onDirty(false);
    setDraft(null);
  }

  return (
    <span className="speaker visit-speaker-name">
      {editing ? (
        <>
          <span aria-hidden="true" className="visit-speaker-mirror">{draft || " "}</span>
          <input
            ref={inputRef}
            type="text"
            maxLength={100}
            value={draft}
            aria-label={label}
            readOnly={disabled}
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => {
              const value = event.currentTarget.value;
              setDraft(value);
              dirty.current = value !== name;
              onDirty(dirty.current);
            }}
            onBlur={(event) => finish(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key !== "Enter" && event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              finish(event.key === "Enter" ? event.currentTarget.value : undefined, true);
            }}
          />
        </>
      ) : disabled ? (
        <span className="visit-speaker-label">{name}</span>
      ) : (
        <button
          ref={buttonRef}
          type="button"
          className="visit-speaker-label"
          aria-label={label + ": " + name}
          onClick={(event) => {
            const el = event.currentTarget;
            const range = event.detail && (event.nativeEvent as PointerEvent).pointerType !== "touch"
              ? caretAtPoint(el, event.clientX, event.clientY)
              : null;
            offset.current = range ? Math.min(name.length, textOffset(el, range)) : name.length;
            setDraft(name);
          }}
        >
          {name}
        </button>
      )}
    </span>
  );
}
