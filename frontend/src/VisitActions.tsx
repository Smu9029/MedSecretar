import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal, ArrowUpRight, Trash2 } from "./WorkspaceIcons";
import type { Visit } from "./domain";

export function VisitActions({
  visit,
  lang,
  openVisit,
  remove,
}: {
  visit: Visit;
  lang: string;
  openVisit: () => void;
  remove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    transformOrigin: string;
  } | null>(null);
  function close(restoreFocus = false) {
    setOpen(false);
    setPosition(null);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!open) return;
    const rect = trigger.current!.getBoundingClientRect();
    const height = menu.current!.offsetHeight;
    const width = menu.current!.offsetWidth;
    const below = rect.bottom + height + 20 <= window.innerHeight;
    const left = Math.max(
      12,
      Math.min(rect.right - width, window.innerWidth - width - 12),
    );
    setPosition({
      left,
      top: below ? rect.bottom + 8 : Math.max(12, rect.top - height - 8),
      transformOrigin: `${Math.max(12, Math.min(width - 12, rect.left + rect.width / 2 - left))}px ${below ? "top" : "bottom"}`,
    });
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !position) return;
    // The portal starts outside the row. Focusing it must not scroll the
    // patient list after we have measured the trigger's viewport position.
    menu.current
      ?.querySelector<HTMLButtonElement>("button")
      ?.focus({ preventScroll: true });
  }, [open, position]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (
        !menu.current?.contains(event.target as Node) &&
        !trigger.current?.contains(event.target as Node)
      )
        close();
    };
    const dismiss = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const label = t("Действия с приёмом", "Visit actions");
  return (
    <div className="patient-actions patient-menu-trigger visit-menu-trigger">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${visit.patient_name}, ${visit.title}`}
        title={label}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <MoreHorizontal size={20} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            aria-label={label}
            className="patient-action-menu"
            style={
              position ?? {
                top: 0,
                left: 0,
                visibility: "hidden",
                animation: "none",
              }
            }
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                close(true);
              }
              if (event.key === "Tab") close();
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                const items = Array.from(
                  menu.current!.querySelectorAll<HTMLButtonElement>("button"),
                );
                const index = items.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          items.length) %
                        items.length;
                items[next]?.focus();
              }
            }}
          >
            <span className="patient-menu-caption">{visit.title}</span>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close();
                openVisit();
              }}
            >
              <ArrowUpRight size={17} />
              {t("Открыть приём", "Open visit")}
            </button>
            <button
              type="button"
              role="menuitem"
              className="patient-delete"
              onClick={() => {
                close(true);
                remove();
              }}
            >
              <Trash2 size={17} />
              {t("Удалить приём", "Delete visit")}
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
