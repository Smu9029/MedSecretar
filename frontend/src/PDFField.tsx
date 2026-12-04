import { tr } from "./i18n";
import {
  useRef,
  type CSSProperties,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import { PaperFieldInk, paperText, type PaperMetric } from "./PaperFieldInk";
import type { PDFOverlay } from "./PDFPreview";
import { adjustFieldBox, isManualField, isToggleField, type FieldBox } from "./form-editor";
import { Menu, ArrowUpRight } from "./WorkspaceIcons";

export default function PDFField({
  field,
  pageWidth,
  pageHeight,
  paperMetric,
  selected,
  disabled,
  layoutMode,
  onSelect,
  onValue,
  onBox,
}: {
  field: PDFOverlay;
  pageWidth: number;
  pageHeight: number;
  paperMetric?: PaperMetric;
  selected: boolean;
  disabled: boolean;
  layoutMode: boolean;
  onSelect: (id: string) => void;
  onValue: (id: string, value: string | boolean) => void;
  onBox: (id: string, box: FieldBox) => void;
}) {
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    box: FieldBox;
    width: number;
    height: number;
    resize: boolean;
    target: HTMLElement;
  } | null>(null);
  const manual = isManualField(field);
  if (field.kind === "protected") return null;
  function begin(event: PointerEvent<HTMLElement>, resize = false) {
    if (disabled || (!manual && !layoutMode)) return;
    const page = event.currentTarget
      .closest(".pdf-page-surface")
      ?.getBoundingClientRect();
    if (!page) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(field.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      box: { ...field.box },
      width: page.width,
      height: page.height,
      resize,
      target: event.currentTarget,
    };
  }
  function move(event: PointerEvent<HTMLElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    onBox(
      field.id,
      adjustFieldBox(
        start.box,
        (event.clientX - start.x) / start.width,
        (event.clientY - start.y) / start.height,
        start.resize,
      ),
    );
  }
  function end(event: PointerEvent<HTMLElement>, commit = true) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    if (commit) move(event);
    if (start.target.hasPointerCapture(event.pointerId))
      start.target.releasePointerCapture(event.pointerId);
    drag.current = null;
  }
  function key(event: KeyboardEvent, resize = false) {
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const direction = directions[event.key];
    if (!direction || disabled) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 0.01 : 0.002;
    onBox(
      field.id,
      adjustFieldBox(
        field.box,
        direction[0] * step,
        direction[1] * step,
        resize,
      ),
    );
  }
  const content = paperText(field);
  const useMeasuredInk = paperMetric && !layoutMode && !isToggleField(field) && content && !/[\r\n]/.test(content);
  const style: CSSProperties = {
    left: `${field.box.x * 100}%`,
    top: `${field.box.y * 100}%`,
    width: `${field.box.width * 100}%`,
    height: `${field.box.height * 100}%`,
    fontSize: `${(100 * (field.font_size || 10)) / pageWidth}cqw`,
  };
  return (
    <div
      className={
        "pdf-edit-field " +
        (selected ? "is-active " : "") +
        (manual ? "is-manual " : "") +
        (layoutMode ? "is-moving " : "") +
        (field.kind === "underline" ? "is-underline-choice" : "")
      }
      style={style}
      data-field-id={field.id}
      data-measured-ink={useMeasuredInk ? true : undefined}
      data-label={field.label}
      title={field.label}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (layoutMode) begin(e);
      }}
      onPointerMove={move}
      onPointerUp={(event) => end(event)}
      onPointerCancel={(event) => end(event, false)}
    >
      {isToggleField(field) ? (
        <input
          type="checkbox"
          aria-label={field.label}
          disabled={disabled}
          checked={field.value === true}
          onFocus={() => onSelect(field.id)}
          onChange={(e) => onValue(field.id, e.target.checked)}
        />
      ) : field.kind === "multiline" ? (
        <textarea
          aria-label={field.label}
          disabled={disabled}
          readOnly={layoutMode}
          value={String(field.value ?? "")}
          onFocus={() => onSelect(field.id)}
          onChange={(e) => onValue(field.id, e.target.value)}
          maxLength={field.max_length ?? 1000}
          spellCheck={false}
        />
      ) : (
        <input
          type={field.kind === "date" ? "date" : "text"}
          inputMode={field.kind === "number" ? "decimal" : "text"}
          aria-label={field.label}
          disabled={disabled}
          readOnly={layoutMode}
          value={String(field.value ?? "")}
          onFocus={() => onSelect(field.id)}
          onChange={(e) => onValue(field.id, e.target.value)}
          maxLength={field.max_length ?? 1000}
          spellCheck={false}
          autoComplete="off"
        />
      )}
      {useMeasuredInk && paperMetric &&
        <PaperFieldInk field={field} width={pageWidth} height={pageHeight} metric={paperMetric}/>}
      {selected && (manual || layoutMode) && !disabled && (
        <>
          <button
            type="button"
            className="pdf-field-move"
            aria-label={tr("Передвинуть: ") + field.label}
            title={tr("Передвинуть")}
            onPointerDown={(e) => begin(e)}
            onKeyDown={(e) => key(e)}
          >
            <Menu size={12} />
          </button>
          <button
            type="button"
            className="pdf-field-resize"
            aria-label={tr("Изменить размер: ") + field.label}
            title={tr("Изменить размер")}
            onPointerDown={(e) => begin(e, true)}
            onKeyDown={(e) => key(e, true)}
          >
            <ArrowUpRight size={11} />
          </button>
        </>
      )}
    </div>
  );
}
