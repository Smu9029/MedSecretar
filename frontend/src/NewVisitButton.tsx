import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "./WorkspaceIcons";

import {
  useVisitButtonMode,
  useVisitButtonCollapsed,
  setVisitButtonCollapsed,
  useMouseNavigation,
} from "./visit-button-preferences";

export function NewVisitButton({
  label,
  collapseLabel,
  expandLabel,
  initiallyCollapsed = false,
  nearEdge = false,
  onClick,
}: {
  label: string;
  collapseLabel: string;
  expandLabel: string;
  initiallyCollapsed?: boolean;
  nearEdge?: boolean;
  onClick: () => void;
}) {
  const tooltipId = useId();
  const buttonId = useId();
  const [dismissed, setDismissed] = useState(false);
  const collapsed = useVisitButtonCollapsed(initiallyCollapsed);
  const mode = useVisitButtonMode();
  const mouseNavigation = useMouseNavigation();
  const isCollapsed = mouseNavigation && collapsed;
  const dockRef = useRef<HTMLDivElement>(null);
  const reopenAfter = useRef<number | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const captionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function showCaption() {
    clearTimeout(captionTimer.current);
    setDismissed(false);
    captionTimer.current = setTimeout(() => setDismissed(true), 1500);
  }
  function cancelClose() {
    clearTimeout(closeTimer.current);
  }
  function closeDock() {
    clearTimeout(openTimer.current);
    // A reverse sweep through the departing button must not reopen it.
    // Rearm only after the animation and a deliberate exit from its hit area.
    reopenAfter.current = performance.now() + 920;
    setVisitButtonCollapsed(true);
    setDismissed(true);
  }
  useEffect(() => {
    function rearm(event: PointerEvent) {
      if (reopenAfter.current === null || performance.now() < reopenAfter.current) return;
      const rect = dockRef.current?.getBoundingClientRect();
      if (rect && (event.clientX < rect.left - 16 || event.clientX > rect.right + 16 ||
        event.clientY < rect.top - 16 || event.clientY > rect.bottom + 16)) {
        reopenAfter.current = null;
      }
    }
    window.addEventListener("pointermove", rearm);
    return () => {
      window.removeEventListener("pointermove", rearm);
      clearTimeout(closeTimer.current);
      clearTimeout(openTimer.current);
      clearTimeout(captionTimer.current);
    };
  }, []);

  return (
    <div
      ref={dockRef}
      className="new-visit-float"
      data-near-edge={nearEdge}
      data-mouse-navigation={mouseNavigation}
      data-collapsed={isCollapsed}
      data-tooltip-dismissed={dismissed}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse" && mouseNavigation) {
          cancelClose();
          if (reopenAfter.current !== null) return;
          clearTimeout(openTimer.current);
          openTimer.current = setTimeout(() => {
            setVisitButtonCollapsed(false);
            showCaption();
          }, 180);
        }
      }}
      onPointerLeave={(event) => {
        clearTimeout(openTimer.current);
        if (
          event.pointerType === "mouse" &&
          mouseNavigation &&
          event.clientX >= event.currentTarget.getBoundingClientRect().right - 1
        ) {
          cancelClose();
          closeTimer.current = setTimeout(
            closeDock,
            mode === "pinned" ? 160 : 0,
          );
        }
      }}
    >
      <span className="new-visit-caption" id={tooltipId} role="tooltip">
        {label}
      </span>
      <button
        id={buttonId}
        type="button"
        className="new-visit-petal"
        aria-label={label}
        aria-describedby={tooltipId}
        tabIndex={isCollapsed ? -1 : 0}
        aria-hidden={isCollapsed}
        inert={isCollapsed}
        onClick={onClick}
        onFocus={showCaption}
        onKeyDown={(event) => {
          if (event.key === "Escape") setDismissed(true);
        }}
      >
        <Plus size={25} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="new-visit-toggle"
        aria-label={isCollapsed ? expandLabel : collapseLabel}
        aria-expanded={!isCollapsed}
        aria-controls={buttonId}
        hidden={!mouseNavigation}
        onClick={() => {
          cancelClose();
          clearTimeout(openTimer.current);
          if (isCollapsed) {
            reopenAfter.current = null;
            setVisitButtonCollapsed(false);
            showCaption();
          } else {
            closeDock();
          }
        }}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m10 7 5 5-5 5" />
        </svg>
      </button>
    </div>
  );
}
