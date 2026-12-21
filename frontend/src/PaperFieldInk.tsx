import { useLayoutEffect, useRef } from "react";
import type { PDFOverlay } from "./PDFPreview";

export type PaperMetric = [baselinePoints: number, fontPoints: number, xPoints?: number | null, strokeEm?: number, minWidthScale?: number];

export function paperText(field: PDFOverlay) {
  const value = String(field.value ?? field.suggestedValue ?? "");
  return field.kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value.split("-").reverse().join(".")
    : value;
}

export function PaperFieldInk({ field, width, height, metric }: {
  field: PDFOverlay;
  width: number;
  height: number;
  metric: PaperMetric;
}) {
  const ink = useRef<SVGTextElement>(null);
  const [baseline, size, x, stroke = 0, minScale = 1] = metric;
  const text = paperText(field);
  const localBaseline = baseline - field.box.y * height;
  const localX = x == null ? 0 : x - field.box.x * width;
  const w = field.box.width * width;
  const h = field.box.height * height;
  const available = w - localX - stroke * size / 2;

  useLayoutEffect(() => {
    const node = ink.current;
    if (!node) return;
    let active = true;
    const fit = () => {
      if (!active) return;
      node.setAttribute("font-size", String(size));
      node.removeAttribute("transform");
      const length = node.getComputedTextLength();
      if (length > available) {
        const fit = (available - 0.2) / length;
        const scale = Math.max(minScale, fit);
        node.setAttribute("font-size", String(Math.max(6, size * fit / scale)));
        if (scale < 1) {
          node.setAttribute("transform", `translate(${localX * (1 - scale)} 0) scale(${scale} 1)`);
        }
      }
    };
    const face = '12px "Priem Paper"';
    if (document.fonts.check(face, text)) fit();
    else void document.fonts.load(face, text).then(fit).catch(() => {});
    return () => { active = false; };
  }, [text, size, available, minScale, localX]);

  if (!text || /[\n\r]/.test(text) || !w || !h) return null;
  return (
    <svg className="paper-field-ink" aria-hidden="true"
      viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <text ref={ink} x={localX} y={localBaseline} fontSize={size}
        strokeWidth={stroke ? `${stroke}em` : 0} strokeLinejoin="round" xmlSpace="preserve">{text}</text>
    </svg>
  );
}
