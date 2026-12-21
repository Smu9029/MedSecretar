export type SheetBounds = { width: number; height: number };
export type SheetRect = { x: number; y: number; width: number; height: number };
export const edges = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export type SheetGesture = "move" | "resize" | typeof edges[number];

function bound(n: number, min: number, max: number) {
  return Math.min(Math.max(n, min), max);
}

export function defaultSheet(size: SheetBounds): SheetRect {
  const height = size.height - Math.min(size.height * .075, 43);
  // Leave breathing room and fit a portrait page, instead of enlarging
  // it to the width of the transcript column. Manual resizing stays unchanged.
  const availableWidth = size.width - Math.min(size.width * .10, 32);
  const heightFit = Math.max(240, (height - 27) * 0.72);
  const width = Math.min(530, availableWidth, heightFit);
  return constrainSheet({ x: (size.width - width) / 2, y: Math.min(15, (size.height - height) / 2), width, height }, size);
}

export function constrainSheet(rect: SheetRect, size: SheetBounds): SheetRect {
  const width = bound(rect.width, Math.min(240, size.width), size.width);
  const height = bound(rect.height, Math.min(210, size.height), size.height);
  return {
    width, height,
    x: bound(rect.x, 0, size.width - width),
    y: bound(rect.y, 0, size.height - height),
  };
}

export function adjustSheet(rect: SheetRect, size: SheetBounds, gesture: SheetGesture, dx: number, dy: number): SheetRect {
  if (gesture === "move") return constrainSheet({ ...rect, x: rect.x + dx, y: rect.y + dy }, size);
  const edge = gesture === "resize" ? "se" : gesture;
  const right = rect.x + rect.width, bottom = rect.y + rect.height;
  const minWidth = Math.min(240, size.width), minHeight = Math.min(210, size.height);
  const x = edge.includes("w") ? bound(rect.x + dx, 0, right - minWidth) : rect.x;
  const y = edge.includes("n") ? bound(rect.y + dy, 0, bottom - minHeight) : rect.y;
  return {
    x, y,
    width: edge.includes("e") ? bound(rect.width + dx, minWidth, size.width - x) : right - x,
    height: edge.includes("s") ? bound(rect.height + dy, minHeight, size.height - y) : bottom - y,
  };
}

// Reserve space for the visit toolbar only on initial placement. Manual moves use the full viewport.
export function arrangeSheet(size: SheetBounds, toolbar: Pick<DOMRect, "bottom" | "left" | "width">,
  index: number, count: number): SheetRect {
  const top = bound(toolbar.bottom, 0, Math.max(0, size.height - 310));
  const area = { width: size.width, height: size.height - top };
  const rect = defaultSheet(area);
  if (count === 1) {
    const center = toolbar.left + toolbar.width / 2;
    return constrainSheet({ ...rect, x: bound(center - rect.width / 2, 12, size.width - rect.width - 12),
      y: top + rect.y }, size);
  }
  const gap = 16;
  const cols = Math.min(count, Math.max(1, Math.floor((area.width - gap) / (280 + gap))));
  const rows = Math.min(Math.ceil(count / cols), Math.max(1, Math.floor(area.height / 390)));
  const inColumn = toolbar.width >= cols * 330 + (cols - 1) * gap;
  const span = inColumn ? toolbar.width : area.width - 2 * gap;
  const center = inColumn ? toolbar.left + toolbar.width / 2 : area.width / 2;
  const width = Math.min(rect.width, (span + gap) / cols - gap);
  const height = Math.min(rect.height, area.height / rows - gap);
  const stack = Math.floor(index / (rows * cols)) % 3;
  const x = center - ((width + gap) * cols - gap) / 2 + (index % cols) * (width + gap);
  const y = top + gap / 2 + (Math.floor(index / cols) % rows) * (height + gap);
  return constrainSheet({ x: x + stack * 5, y: y + stack * 6, width, height }, size);
}
