import { type PointerEvent, useLayoutEffect, useRef } from "react";
import { caretAtPoint, textEntryFocused } from "./inline-caret";

const CARET_IDLE_MS = 110;
const CARET_FOCUS_MS = 380;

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
  const hoverCaret = useRef<HTMLSpanElement>(null);
  const settleTimer = useRef<number | undefined>(undefined);
  const followingPointer = useRef(false);
  const startedByTouch = useRef(false);
  const localDraft = useRef(false);

  useLayoutEffect(() => {
    const element = field.current!;
    if (!localDraft.current && element.textContent !== title)
      element.textContent = title;
  }, [title]);

  useLayoutEffect(() => {
    return () => window.clearTimeout(settleTimer.current);
  }, []);

  function clearHoverCaret() {
    window.clearTimeout(settleTimer.current);
    const marker = hoverCaret.current;
    if (marker) delete marker.dataset.phase;
  }

  function followPointer(event: PointerEvent<HTMLSpanElement>) {
    if (disabled || event.pointerType !== "mouse" || event.buttons) return;
    const element = event.currentTarget;
    const focused = document.activeElement === element;
    if (focused ? !followingPointer.current : textEntryFocused()) return;
    const caret = caretAtPoint(element, event.clientX, event.clientY);
    if (!caret) {
      clearHoverCaret();
      return;
    }
    if (!focused) {
      element.focus({ preventScroll: true });
      followingPointer.current = true;
    }
    const selection = element.ownerDocument.getSelection();
    if (
      selection &&
      (!selection.isCollapsed ||
        selection.anchorNode !== caret.startContainer ||
        selection.anchorOffset !== caret.startOffset)
    ) {
      selection.removeAllRanges();
      selection.addRange(caret);
    }

    const marker = hoverCaret.current!;
    const textRect = caret.getBoundingClientRect();
    if (!textRect.height) {
      clearHoverCaret();
      return;
    }
    const headingRect = element.parentElement!.getBoundingClientRect();
    const lowerInset = Math.min(3, textRect.height * 0.1);
    const height = textRect.height * 0.82;
    const x = textRect.left - headingRect.left;
    const y = textRect.bottom - headingRect.top - lowerInset - height;
    marker.style.transform = `translate(${x}px, ${y}px)`;
    marker.style.height = `${height}px`;
    marker.style.setProperty("--caret-focus-duration", `${CARET_FOCUS_MS}ms`);
    marker.style.setProperty(
      "--caret-top-inset",
      `${textRect.height - height - lowerInset}px`,
    );
    marker.style.setProperty("--caret-bottom-inset", `${lowerInset}px`);
    marker.dataset.phase = "moving";
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      marker.dataset.phase = "settling";
      settleTimer.current = window.setTimeout(() => {
        marker.dataset.phase = "resting";
      }, CARET_FOCUS_MS);
    }, CARET_IDLE_MS);
  }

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
        onPointerEnter={followPointer}
        onPointerMove={followPointer}
        onPointerLeave={(event) => {
          clearHoverCaret();
          if (followingPointer.current) event.currentTarget.blur();
        }}
        onPointerDown={(event) => {
          clearHoverCaret();
          followingPointer.current = false;
          startedByTouch.current =
            event.pointerType === "touch" &&
            event.currentTarget.ownerDocument.activeElement !==
              event.currentTarget;
        }}
        onPointerCancel={() => {
          clearHoverCaret();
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
          clearHoverCaret();
          followingPointer.current = false;
          localDraft.current = event.currentTarget.innerText !== title;
          onDirty(localDraft.current);
        }}
        onBlur={(event) => {
          clearHoverCaret();
          followingPointer.current = false;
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
          clearHoverCaret();
          followingPointer.current = false;
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" || event.key === "Escape") {
            event.preventDefault();
            if (event.key === "Escape") reset(event.currentTarget);
            event.currentTarget.blur();
          }
        }}
      />
      <span
        ref={hoverCaret}
        className="visit-title-hover-caret"
        aria-hidden="true"
      >
        <span className="visit-title-caret-axis" />
        <span className="visit-title-caret-haze" />
        <span className="visit-title-caret-edge" />
      </span>
    </h1>
  );
}
