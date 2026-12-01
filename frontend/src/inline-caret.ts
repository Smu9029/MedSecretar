export function caretAtPoint(element: HTMLElement, x: number, y: number) {
  const document = element.ownerDocument;
  const position = document.caretPositionFromPoint?.(x, y);
  const range = position
    ? document.createRange()
    : document.caretRangeFromPoint?.(x, y);
  if (!range) return null;
  if (position) range.setStart(position.offsetNode, position.offset);
  range.collapse(true);
  return element.contains(range.startContainer) ? range : null;
}

export function textOffset(element: HTMLElement, caret: Range) {
  const prefix = element.ownerDocument.createRange();
  prefix.selectNodeContents(element);
  prefix.setEnd(caret.startContainer, caret.startOffset);
  return prefix.toString().length;
}

export function textEntryFocused() {
  return document.activeElement?.matches(
    "input, textarea, [contenteditable='plaintext-only'], [contenteditable='true']",
  );
}
