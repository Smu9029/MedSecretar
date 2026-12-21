import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { adjustSheet, arrangeSheet, constrainSheet, edges, type SheetBounds, type SheetGesture, type SheetRect } from "./inline-sheet-geometry";
import type { SheetView } from "./visit-sheet-session";
import { ArrowLeft, ArrowUpRight, Plus, X } from "./WorkspaceIcons";
import { readerDocumentLabel, smoothReaderWheel } from "./visit-reader";

const edgeLabels = {
  n: ["верхняя граница", "top"], ne: ["правый верхний угол", "top right"],
  e: ["правая граница", "right"], s: ["нижняя граница", "bottom"],
  sw: ["левый нижний угол", "bottom left"], w: ["левая граница", "left"],
  nw: ["левый верхний угол", "top left"],
};

export default function InlineVisitSheet({ title, code, lang, children, onDismiss, dismissDisabled,
  id, index, count, layer, layout, view, saving, onActivate }: {
  view: SheetView;
  saving: boolean;
  id: number;
  index: number;
  count: number;
  layer: number;
  layout: number;
  onActivate: () => void;
  title: string;
  code?: string;
  lang: string;
  children: ReactNode;
  onDismiss: () => void;
  dismissDisabled?: boolean;
}) {
  const initial = useRef<SheetRect | undefined>(undefined);
  const lastLayout = useRef(layout);
  const sheet = useRef<HTMLDialogElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const inlineScroll = useRef(view.scroll ?? 0);
  const expandedScroll = useRef(view.expandedScroll ?? 0);
  const zoomAnchor = useRef<{ x: number; y: number; atTop: boolean } | null>(null);
  const paperViewport = useRef<HTMLDivElement>(null);
  const wheelScroll = useRef<ReturnType<typeof smoothReaderWheel> | null>(null);
  const bounds = useRef<SheetBounds>({ width: 0, height: 0 });
  const current = useRef<SheetRect | undefined>(view.rect);
  const placed = useRef(!!view.rect);
  const [rect, setRect] = useState<SheetRect | undefined>(view.rect);
  const [paper, setPaper] = useState({ height: 0, scale: 1 });
  const drag = useRef<{ id: number; kind: SheetGesture; x: number; y: number; rect: SheetRect } | undefined>(undefined);
  const [gesture, setGesture] = useState<SheetGesture>();
  const [reading, setReading] = useState(false);
  const [zoom, setZoom] = useState(view.zoom ?? 100);
  const [readingWidth, setReadingWidth] = useState(800);
  const english = lang === "en";
  function update(next: SheetRect) {
    view.rect = placed.current ? next : undefined;
    const last = current.current;
    if (last && last.x === next.x && last.y === next.y && last.width === next.width && last.height === next.height) return;
    current.current = next;
    setRect(next);
  }
  useLayoutEffect(() => {
    const node = sheet.current;
    const pane = paperViewport.current;
    if (!node || !pane) return;
    if (node.open) node.close();
    if (reading) {
      node.showModal();
      backButton.current?.focus({ preventScroll: true });
    } else {
      node.setAttribute("open", "");
      if (inlineScroll.current || expandedScroll.current) pane.scrollTop = inlineScroll.current;
      if (expandButton.current && node.dataset.wasExpanded) {
        expandButton.current.focus({ preventScroll: true });
      }
    }
  }, [reading]);
  useLayoutEffect(() => {
    if (!reading) return;
    const node = paperViewport.current;
    if (!node) return;
    const measure = () => {
      const gutter = node.clientWidth < 560 ? 12 : 28;
      setReadingWidth(Math.max(100, Math.min(800, node.clientWidth - 2 * gutter)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    const scroller = smoothReaderWheel(node, window.matchMedia("(prefers-reduced-motion: reduce)"));
    wheelScroll.current = scroller;
    const frame = requestAnimationFrame(() => { node.scrollTop = expandedScroll.current; });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scroller.dispose();
      if (wheelScroll.current === scroller) wheelScroll.current = null;
    };
  }, [reading]);
  useLayoutEffect(() => {
    const node = paperViewport.current;
    const anchor = zoomAnchor.current;
    if (!node || !reading || !anchor) return;
    zoomAnchor.current = null;
    node.scrollLeft = anchor.x * node.scrollWidth - node.clientWidth / 2;
    node.scrollTop = anchor.atTop ? 0 : anchor.y * node.scrollHeight - node.clientHeight / 2;
  }, [zoom, reading]);
  useLayoutEffect(() => {
    const node = sheet.current?.parentElement;
    const toolbar = document.querySelector(".visit-timeline-toolbar");
    if (!node || !toolbar) return;
    if (lastLayout.current !== layout) {
      placed.current = false;
      lastLayout.current = layout;
    }
    const measure = () => {
      const width = node.clientWidth, height = node.clientHeight;
      if (!width || !height) return;
      bounds.current = { width, height };
      initial.current = arrangeSheet(bounds.current, toolbar.getBoundingClientRect(), index, count);
      update(placed.current && current.current ? constrainSheet(current.current, bounds.current) : initial.current);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [index, count, layout]);
  useLayoutEffect(() => {
    const pane = paperViewport.current;
    if (!pane || reading) return;
    const protocol = pane.querySelector<HTMLElement>(".inline-visit-protocol");
    function measurePaper() {
      if (!pane) return;
      const height = pane.clientHeight;
      const width = pane.clientWidth;
      // offsetWidth/offsetHeight are unzoomed layout pixels, avoiding a
      // feedback loop when the fitted sheet itself changes size.
      const scale = protocol && width && height
        ? Math.min(1, width / (protocol.offsetWidth || width), height / (protocol.offsetHeight || height))
        : 1;
      setPaper((last) => last.height === height && last.scale === scale ? last : { height, scale });
    }
    measurePaper();
    const observer = new ResizeObserver(measurePaper);
    observer.observe(pane);
    if (protocol) observer.observe(protocol);
    return () => observer.disconnect();
  }, [reading]);
  // A restored PDF receives its actual dimensions after its draft and page metrics arrive.
  useLayoutEffect(() => {
    const pane = paperViewport.current;
    const pages = pane?.firstElementChild;
    const top = view.scroll;
    if (!pane || !pages || !top || reading) return;
    const observer = new ResizeObserver(() => {
      if (pane.scrollHeight - pane.clientHeight < top - 1) return;
      pane.scrollTop = top;
      observer.disconnect();
    });
    observer.observe(pages);
    const cancel = () => observer.disconnect();
    pane.addEventListener("pointerdown", cancel);
    pane.addEventListener("wheel", cancel);
    return () => {
      observer.disconnect();
      pane.removeEventListener("pointerdown", cancel);
      pane.removeEventListener("wheel", cancel);
    };
  }, [view, reading]);
  function openReading() {
    view.scroll = inlineScroll.current = paperViewport.current?.scrollTop ?? 0;
    setReading(true);
  }
  function closeReading() {
    if (sheet.current) sheet.current.dataset.wasExpanded = "true";
    view.expandedScroll = expandedScroll.current = paperViewport.current?.scrollTop ?? 0;
    setReading(false);
  }
  function changeZoom(next: number) {
    const value = Math.max(50, Math.min(250, next));
    const node = paperViewport.current;
    if (value === zoom || !node) return;
    wheelScroll.current?.stop();
    zoomAnchor.current = {
      x: (node.scrollLeft + node.clientWidth / 2) / Math.max(1, node.scrollWidth),
      y: (node.scrollTop + node.clientHeight / 2) / Math.max(1, node.scrollHeight),
      atTop: node.scrollTop <= 1,
    };
    view.zoom = value;
    setZoom(value);
  }
  function readingKeys(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
        (event.target as HTMLElement).closest("input, textarea, select, [role='textbox'], [contenteditable]:not([contenteditable='false'])")) return;
    const pane = paperViewport.current;
    if (pane && ["PageDown", "PageUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      wheelScroll.current?.stop();
      const top = event.key === "Home" ? 0 : event.key === "End" ? pane.scrollHeight :
        pane.scrollTop + pane.clientHeight * (event.key === "PageDown" ? .88 : -.88);
      pane.scrollTo({
        top,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
      return;
    }
    const next = event.key === "+" || event.key === "=" ? zoom + 10 :
      event.key === "-" ? zoom - 10 : event.key === "0" ? 100 : null;
    if (next === null) return;
    event.preventDefault();
    changeZoom(next);
  }
  function reset() {
    placed.current = false;
    if (initial.current) update(initial.current);
  }
  function begin(event: PointerEvent<HTMLButtonElement>, kind: SheetGesture) {
    if (!current.current || drag.current || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, kind, rect: current.current, x: event.clientX, y: event.clientY };
    setGesture(kind);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const operation = drag.current;
    if (!operation || operation.id !== event.pointerId) return;
    const dx = event.clientX - operation.x, dy = event.clientY - operation.y;
    if (dx || dy) placed.current = true;
    update(adjustSheet(constrainSheet(operation.rect, bounds.current), bounds.current, operation.kind, dx, dy));
  }
  function end(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = undefined;
    setGesture(undefined);
  }
  function key(event: KeyboardEvent<HTMLButtonElement>, kind: SheetGesture) {
    if (!current.current) return;
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    if (event.key === "Home") {
      event.preventDefault();
      reset();
      return;
    }
    const direction = steps[event.key];
    if (!direction) return;
    event.preventDefault();
    placed.current = true;
    const step = event.shiftKey ? 24 : 8;
    update(adjustSheet(current.current, bounds.current, kind, direction[0] * step, direction[1] * step));
  }
  function dismissKey(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
        !["Escape", "Delete", "Backspace"].includes(event.key) || dismissDisabled || drag.current) return;
    const target = event.target as HTMLElement;
    const selection = target.ownerDocument.getSelection();
    if (event.key !== "Escape" && (target.closest("input, textarea, select, [role='textbox'], [contenteditable]:not([contenteditable='false'])") ||
        (selection && !selection.isCollapsed))) return;
    event.preventDefault();
    event.stopPropagation();
    onDismiss();
  }
  return (
      <dialog ref={sheet} className={"inline-visit-sheet" + (gesture ? " is-adjusting" : "")}
        style={!reading && rect ? { left: rect.x, top: rect.y, width: rect.width, height: rect.height, zIndex: layer } : undefined}
        data-sheet-id={id} aria-busy={saving} data-active={layer === count} onPointerDownCapture={onActivate} onFocusCapture={onActivate}
        data-reading={reading} aria-label={title} tabIndex={0}
        onCancel={(event) => { event.preventDefault(); if (reading) closeReading(); }}
        onKeyDown={reading ? readingKeys : dismissKey}
        onClick={(event) => {
          if (reading) return;
          const target = event.target as HTMLElement;
          if (!target.closest("button, a, input, textarea, select, [contenteditable]") &&
              target.ownerDocument.getSelection()?.isCollapsed) sheet.current?.focus({ preventScroll: true });
        }}>
        <div className="inline-visit-sheet-header">
        {reading ? (
          <>
            <button type="button" ref={backButton} className="visit-sheet-reader-back" onClick={closeReading}
              aria-label={english ? "Back to sheet" : "Вернуться к листу"} title={english ? "Back to sheet (Esc)" : "Вернуться к листу (Esc)"}>
              <ArrowLeft size={17} aria-hidden="true" />
              <span>{english ? "Back" : "К листу"}</span>
            </button>
            <div className="visit-sheet-reader-controls" role="group" aria-label={english ? "Zoom" : "Масштаб"}>
              <button type="button" className="visit-sheet-zoom-step" onClick={() => changeZoom(zoom - 10)} disabled={zoom === 50}
                aria-label={english ? "Zoom out" : "Уменьшить масштаб"}><span aria-hidden="true">−</span></button>
              <button type="button" className="visit-sheet-zoom-value" onClick={() => changeZoom(100)}
                aria-label={(english ? "Zoom: " : "Масштаб: ") + zoom + "%"}
                title={english ? "Reset zoom" : "Сбросить масштаб"}>{zoom}%</button>
              <button type="button" className="visit-sheet-zoom-step" onClick={() => changeZoom(zoom + 10)} disabled={zoom === 250}
                aria-label={english ? "Zoom in" : "Увеличить масштаб"}><Plus size={16} aria-hidden="true" /></button>
            </div>
            <div className="visit-sheet-reader-title" data-form-code={Boolean(code?.trim())} title={title} aria-hidden="true">
              {readerDocumentLabel(title, code)}
            </div>
          </>
        ) : (<>
          <button type="button" className="inline-visit-sheet-move"
            aria-label={english ? "Move sheet" : "Переместить лист"}
            title={english ? "Drag the top edge to move" : "Потяните за верхнюю границу"}
            onPointerDown={(e) => begin(e, "move")} onPointerMove={move}
            onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
            onKeyDown={(e) => key(e, "move")} onDoubleClick={reset}>
            <span aria-hidden="true">{readerDocumentLabel(title, code)}</span>
          </button>
          <button type="button" ref={expandButton} className="inline-visit-sheet-zoom"
            aria-label={english ? "Open full-page document" : "Открыть документ на всю страницу"}
            title={english ? "Open full-page document" : "Открыть на всю страницу"} onClick={openReading}>
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
          <button type="button" className="inline-visit-sheet-close" disabled={dismissDisabled}
            aria-label={english ? "Hide sheet" : "Убрать лист с экрана"}
            aria-keyshortcuts="Escape Delete Backspace"
            title={english ? "Hide sheet (Esc)" : "Убрать лист с экрана (Esc)"}
            onClick={onDismiss}>
            <X size={15} aria-hidden="true" />
          </button>
        </>)}
        </div>
        <div className="inline-visit-sheet-scroll" ref={paperViewport}
          onScroll={event => {
            if (reading) view.expandedScroll = event.currentTarget.scrollTop;
            else view.scroll = event.currentTarget.scrollTop;
          }}
          tabIndex={reading ? 0 : undefined}
          aria-label={reading ? (english ? "Document pages" : "Страницы документа") : undefined}
          style={{ "--inline-paper-height": paper.height ? Math.max(1, paper.height - 2) + "px" : "300px",
            "--inline-paper-scale": paper.scale,
            "--reading-paper-width": `${readingWidth * zoom / 100}px`,
            "--reading-paper-scale": readingWidth * zoom / 57000 } as CSSProperties}>
          <div className="inline-visit-sheet-pages">{children}</div>
        </div>
        {!reading && edges.map(edge => (
          <button key={edge} type="button" className={"inline-visit-sheet-resize" + (edge.length === 2 ? " is-corner" : "")}
            data-edge={edge} data-dragging={gesture === edge}
            tabIndex={edge === "se" ? 0 : -1}
            aria-label={edge === "se" ? (english ? "Resize sheet" : "Изменить размер листа") :
              (english ? "Resize from " : "Изменить размер, ") + edgeLabels[edge][english ? 1 : 0]}
            onPointerDown={(e) => begin(e, edge)} onPointerMove={move}
            onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
            onKeyDown={(e) => key(e, edge)} onDoubleClick={reset} />
        ))}
      </dialog>
  );
}
