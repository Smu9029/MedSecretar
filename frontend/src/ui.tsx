import { tr } from "./i18n";
import { ArrowLeft, Files, Search, X } from "./WorkspaceIcons";
import type { LucideIcon } from "./WorkspaceIcons";
import {
  useEffect,
  useId,
  useLayoutEffect,
  type ComponentProps,
  useRef,
  useState,
  type AnimationEventHandler,
  type ReactNode,
} from "react";

export function Button({
  children,
  onClick,
  variant = "",
  disabled = false,
  type = "button",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: string;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  return (
    <button
      className={`button ${variant} ${className}`}
      onClick={onClick}
      disabled={disabled}
      type={type}
    >
      {children}
    </button>
  );
}
// A backdrop press should dismiss one layer only. Remember where the press
// began so selecting text or dragging a sheet outside never closes it.
function outsideDialog(event: React.MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const { top, right, bottom, left } =
    event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < left ||
    event.clientX >= right ||
    event.clientY < top ||
    event.clientY >= bottom
  );
}

export function Dialog({
  onDismiss,
  dismissDisabled,
  ...props
}: ComponentProps<"dialog"> & {
  onDismiss: () => void;
  dismissDisabled?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    node
      .querySelector<HTMLElement>("[data-initial-focus]")
      ?.focus({ preventScroll: true });
    // Close before React detaches the node so the browser restores focus.
    return () => node.close();
  }, []);
  return (
    <dialog
      {...props}
      ref={ref}
      onPointerDown={(event) => {
        press.current =
          !dismissDisabled &&
          event.button === 0 &&
          event.isPrimary &&
          outsideDialog(event) &&
          !event.currentTarget.querySelector("[data-popover-open=true]")
            ? { x: event.clientX, y: event.clientY }
            : null;
      }}
      onPointerCancel={() => {
        press.current = null;
      }}
      onClick={(event) => {
        const start = press.current;
        press.current = null;
        if (
          start &&
          event.detail > 0 &&
          !dismissDisabled &&
          outsideDialog(event) &&
          Math.hypot(event.clientX - start.x, event.clientY - start.y) < 10
        )
          onDismiss();
      }}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!dismissDisabled) onDismiss();
      }}
    />
  );
}

export function usePopover<T extends HTMLElement>(
  open: boolean,
  close: () => void,
) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !open) return;
    const outside = (event: Event) => {
      const target = event.target as Element;
      // A child opened through a portal lives outside its trigger's DOM tree.
      const modal = target.closest("dialog:modal");
      if (modal && !modal.contains(node)) return;
      if (!node.contains(target)) close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open, close]);
  return {
    ref,
    "data-popover-open": open,
    onKeyDown(event: React.KeyboardEvent<T>) {
      if (!open || event.key !== "Escape" || event.defaultPrevented ||
          !event.currentTarget.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      ref.current?.querySelector<HTMLElement>("button, summary")?.focus();
    },
  };
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
  className = "",
  backLabel,
  dismissDisabled = false,
  onAnimationEnd,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
  backLabel?: string;
  dismissDisabled?: boolean;
  onAnimationEnd?: AnimationEventHandler<HTMLDialogElement>;
}) {
  const titleId = useId();
  const dismissButton = (
    <button
      type="button"
      className="icon-button"
      aria-label={backLabel ?? tr("Закрыть")}
      title={(backLabel ?? tr("Закрыть")) + " (Esc)"}
      aria-keyshortcuts="Escape"
      disabled={dismissDisabled}
      onClick={onClose}
    >
      {backLabel ? <ArrowLeft size={21} /> : <X size={20} />}
    </button>
  );
  return (
    <Dialog
      aria-labelledby={titleId}
      className={"modal " + (wide ? "wide " : "") + className}
      onDismiss={onClose}
      dismissDisabled={dismissDisabled}
      onAnimationEnd={onAnimationEnd}
    >
      <header>
        {backLabel && dismissButton}
        <h2 id={titleId}>{title}</h2>
        {!backLabel && dismissButton}
      </header>
      {children}
    </Dialog>
  );
}
export function Empty({
  icon: Icon = Files,
  title,
  text,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={25} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  );
}
export function PageHeading({
  title,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  );
}
export function CompactSearch({
  value,
  set,
  placeholder,
}: {
  value: string;
  set: (s: string) => void;
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const id = useId();
  const expanded = open || pinned || !!value;
  useEffect(() => {
    if (!pinned) return;
    const timer = window.setTimeout(() => input.current?.focus(), 230);
    return () => window.clearTimeout(timer);
  }, [pinned]);
  return (
    <div
      ref={container}
      className={"compact-search" + (expanded ? " is-open" : "")}
      onMouseEnter={() => {
        if (window.matchMedia("(hover: hover)").matches) setOpen(true);
      }}
      onMouseLeave={() => {
        if (!pinned && !container.current?.contains(document.activeElement))
          setOpen(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setPinned(false);
          setOpen(false);
        }
      }}
    >
      <button
        className="icon-button"
        type="button"
        aria-label={placeholder}
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => {
          setOpen(true);
          setPinned(true);
        }}
      >
        <Search size={18} />
      </button>
      <input
        ref={input}
        id={id}
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        aria-hidden={!expanded}
        disabled={!expanded}
        tabIndex={expanded ? 0 : -1}
        onChange={(e) => set(e.target.value)}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            set("");
            setPinned(false);
            setOpen(false);
            input.current?.blur();
          }
        }}
      />
      {value && (
        <button
          className="icon-button"
          type="button"
          aria-label={tr("Очистить поиск")}
          onClick={() => {
            set("");
            input.current?.focus();
          }}
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
export function SearchBar({
  value,
  set,
  placeholder,
}: {
  value: string;
  set: (s: string) => void;
  placeholder: string;
}) {
  return (
    <label className="search-field">
      <Search size={18} />
      <input
        value={value}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            set("");
          }
        }}
        onChange={(e) => set(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {value && (
        <button onClick={() => set("")} aria-label={tr("Очистить поиск")}>
          <X size={15} />
        </button>
      )}
    </label>
  );
}
export function Filter({
  value,
  set,
  options,
}: {
  value: string;
  set: (s: string) => void;
  options: string[][];
}) {
  return (
    <div className="filter-tabs" role="group" aria-label={tr("Фильтр списка")}>
      {options.map(([v, label]) => (
        <button
          key={v}
          className={value === v ? "selected" : ""}
          aria-pressed={value === v}
          onClick={() => set(v)}
        >
          {tr(label)}
        </button>
      ))}
    </div>
  );
}
