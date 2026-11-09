import { tr } from "./i18n";
import { Files, Search, X } from "./WorkspaceIcons";
import type { LucideIcon } from "./WorkspaceIcons";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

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
export function Modal({
  title,
  children,
  onClose,
  wide = false,
  className = "",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={"modal " + (wide ? "wide " : "") + className}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label={tr("Закрыть")}
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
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
