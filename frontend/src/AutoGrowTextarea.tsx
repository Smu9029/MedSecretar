import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react";

export default function AutoGrowTextarea({
  value,
  initialSelection,
  ...props
}: ComponentPropsWithoutRef<"textarea"> & { initialSelection?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (initialSelection === undefined) return;
    ref.current?.focus({ preventScroll: true });
    ref.current?.setSelectionRange(initialSelection, initialSelection);
  }, [initialSelection]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      if (!element.getClientRects().length) return;
      element.style.height = "auto";
      const style = getComputedStyle(element);
      const borders =
        parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      element.style.height = `${element.scrollHeight + borders}px`;
    };
    fit();
    let width = element.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const nextWidth = element.getBoundingClientRect().width;
      if (nextWidth !== width) {
        width = nextWidth;
        fit();
      }
    });
    observer.observe(element);
    // A field can start inside a collapsed <details> element.
    const details = element.closest("details");
    details?.addEventListener("toggle", fit);
    let active = true;
    document.fonts.ready.then(() => {
      if (active) fit();
    });
    return () => {
      active = false;
      observer.disconnect();
      details?.removeEventListener("toggle", fit);
    };
  }, [value]);

  return (
    <textarea
      {...props}
      ref={ref}
      value={value}
      style={{
        ...props.style,
        boxSizing: "border-box",
        maxHeight: "none",
        overflow: "hidden",
        overflowWrap: "anywhere",
        resize: "none",
      }}
    />
  );
}
