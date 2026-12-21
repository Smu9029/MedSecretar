export function readerDocumentLabel(title: string, code?: string) {
  const value = code?.trim();
  if (!value) return title;
  const number = value.match(/^(\d{3}(?:[-‑][\p{L}\d]+)?)\s*\/?\s*[уu](?:\s*[-‑]\s*(\d{2,4}))?(?=\s|·|$)/iu);
  return number ? number[1].replace("‑", "-") + "у" + (number[2] ? "-" + number[2] : "") : value;
}

/** Ease only vertical mouse-wheel scrolling inside the reader, without replacing touch or horizontal scrolling. */
export function smoothReaderWheel(node: HTMLElement, reducedMotion: MediaQueryList) {
  let target = node.scrollTop;
  let frame = 0;
  let lastTime = 0;
  let position = target;
  const win = node.ownerDocument.defaultView;
  if (!win) return { stop() {}, dispose() {} };
  const max = () => Math.max(0, node.scrollHeight - node.clientHeight);
  const clamp = (value: number) => Math.min(max(), Math.max(0, value));
  const stop = () => {
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    position = target = node.scrollTop;
  };
  function animate(now: number) {
    const elapsed = lastTime ? Math.min(42, now - lastTime) : 14;
    lastTime = now;
    target = clamp(target);
    position += (target - position) * (1 - Math.exp(-elapsed / 46));
    const done = Math.abs(target - position) < .7;
    node.scrollTop = done ? target : position;
    if (done) {
      frame = 0;
      lastTime = 0;
    } else frame = win!.requestAnimationFrame(animate);
  }
  function wheel(event: WheelEvent) {
    if (event.defaultPrevented || !event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.altKey || reducedMotion.matches || !max()) return;
    const mode = event.deltaMode;
    if (!event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const field = (event.target as Element | null)?.closest?.("textarea, select, [contenteditable]");
    if (field && field.scrollHeight > field.clientHeight + 1) return;
    event.preventDefault();
    if (!frame) position = target = node.scrollTop;
    const units = mode === 1 ? 18 : mode === 2 ? node.clientHeight * .88 : 1;
    target = clamp(target + event.deltaY * units);
    if (!frame && Math.abs(target - position) >= .7) frame = win!.requestAnimationFrame(animate);
  }
  node.addEventListener("wheel", wheel, { passive: false });
  node.addEventListener("pointerdown", stop);
  reducedMotion.addEventListener("change", stop);
  return {
    stop,
    dispose() {
      stop();
      node.removeEventListener("wheel", wheel);
      node.removeEventListener("pointerdown", stop);
      reducedMotion.removeEventListener("change", stop);
    },
  };
}
