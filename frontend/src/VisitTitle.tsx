import { useLayoutEffect, useRef } from "react";

export default function VisitTitle({
  title,
  label,
  disabled,
  onSave,
  onDirty,
}: {
  title: string;
  label: string;
  disabled: boolean;
  onSave: (title: string) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const field = useRef<HTMLSpanElement>(null);
  const startedByTouch = useRef(false);
  const localDraft = useRef(false);

  useLayoutEffect(() => {
    const element = field.current!;
    if (!localDraft.current && element.textContent !== title)
      element.textContent = title;
  }, [title]);

  function reset(element: HTMLElement) {
    element.textContent = title;
    localDraft.current = false;
    onDirty(false);
  }

  return (
    <h1 className="visit-title">
      <span
        ref={field}
        className="visit-title-field"
        role="textbox"
        aria-label={label}
        aria-readonly={disabled}
        contentEditable={disabled ? false : "plaintext-only"}
        enterKeyHint="done"
        onPointerDown={(event) => {
          startedByTouch.current =
            event.pointerType === "touch" &&
            event.currentTarget.ownerDocument.activeElement !==
              event.currentTarget;
        }}
        onPointerCancel={() => {
          startedByTouch.current = false;
        }}
        onClick={(event) => {
          if (disabled || !startedByTouch.current) return;
          startedByTouch.current = false;
          const element = event.currentTarget;
          element.focus({ preventScroll: true });
          const selection = element.ownerDocument.getSelection();
          selection?.selectAllChildren(element);
          selection?.collapseToEnd();
        }}
        onInput={(event) => {
          localDraft.current = event.currentTarget.innerText !== title;
          onDirty(localDraft.current);
        }}
        onBlur={(event) => {
          const element = event.currentTarget;
          const next = element.innerText.replace(/[\r\n]+/g, " ").trim();
          if (!next || next === title) {
            reset(element);
          } else {
            element.textContent = next;
            localDraft.current = false;
            onSave(next);
          }
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" || event.key === "Escape") {
            event.preventDefault();
            if (event.key === "Escape") reset(event.currentTarget);
            event.currentTarget.blur();
          }
        }}
      />
    </h1>
  );
}
