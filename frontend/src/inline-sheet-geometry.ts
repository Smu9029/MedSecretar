export type SheetBounds = { width: number; height: number };
export type SheetRect = { x: number; y: number; width: number; height: number };
export type SheetGesture = "move" | "resize";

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
  return {
    ...rect,
    width: bound(rect.width + dx, Math.min(240, size.width - rect.x), size.width - rect.x),
    height: bound(rect.height + dy, Math.min(210, size.height - rect.y), size.height - rect.y),
  };
}
