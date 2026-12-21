import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "./api";
import type { Patient } from "./domain";
import {
  Eye,
  Archive,
  RotateCcw,
  Trash2,
  Pencil,
  MoreHorizontal,
  ChevronRight,
} from "./WorkspaceIcons";

export function PatientActions({
  patient,
  lang,
  ask,
  onChanged,
  notify,
  compact = false,
  onEdit,
  onOpen,
}: {
  patient: Patient;
  lang: string;
  compact?: boolean;
  onEdit: () => void;
  onOpen?: () => void;
  ask: (title: string, text: string, run: () => Promise<void>) => void;
  onChanged: (patient?: Patient) => Promise<void>;
  notify: (text: string, error?: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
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
  async function update(flags: { archived?: boolean; tracked?: boolean }) {
    setBusy(true);
    try {
      const updated = await api<Patient>(
        `/patients/${patient.id}/flags`,
        "PATCH",
        flags,
      );
      await onChanged(updated);
      notify(
        flags.archived !== undefined
          ? flags.archived
            ? t(
                "Пациент в архиве. История сохранена",
                "Patient archived. History preserved",
              )
            : t("Пациент восстановлен", "Patient restored")
          : flags.tracked
            ? t("Пациент добавлен в отслеживание", "Patient added to watchlist")
            : t("Отслеживание отключено", "Removed from watchlist"),
      );
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true);
    } finally {
      setBusy(false);
    }
  }
  const track = patient.tracked
    ? t("Не отслеживать", "Stop tracking")
    : t("Отслеживать", "Track patient");
  const archive = patient.archived
    ? t("Вернуть из архива", "Restore patient")
    : t("В архив", "Archive patient");
  return (
    <div
      className={`patient-actions patient-menu-trigger ${compact ? "compact" : ""}`}
    >
      <button
        ref={trigger}
        type="button"
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t("Действия с пациентом", "Patient actions")}: ${patient.name}`}
        title={t("Действия с пациентом", "Patient actions")}
        onClick={() => {
          if (open) close();
          else {
            onOpen?.();
            setOpen(true);
          }
        }}
      >
        {compact ? (
          <ChevronRight size={17} className="patient-menu-chevron" />
        ) : (
          <MoreHorizontal size={20} />
        )}
        {!compact && t("Действия с пациентом", "Patient actions")}
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            aria-label={t("Действия с пациентом", "Patient actions")}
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
            <span className="patient-menu-caption">
              {t("Карточка пациента", "Patient record")}
            </span>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close(true);
                onEdit();
              }}
            >
              <Pencil size={17} />
              {t("Редактировать", "Edit patient")}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close(true);
                void update({ tracked: !patient.tracked });
              }}
            >
              <Eye size={17} />
              {track}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close(true);
                void update({ archived: !patient.archived });
              }}
            >
              {patient.archived ? (
                <RotateCcw size={17} />
              ) : (
                <Archive size={17} />
              )}
              {archive}
            </button>
            <button
              type="button"
              role="menuitem"
              className="patient-delete"
              onClick={() => {
                close();
                ask(
                  t("Удалить пациента?", "Delete patient?"),
                  `${patient.name}. ${t("Будут удалены все его приёмы, вложения и документы. Это действие нельзя отменить. Чтобы сохранить историю, отправьте пациента в архив.", "All visits, attachments and documents will be permanently deleted. Archive the patient to preserve their history.")}`,
                  async () => {
                    setBusy(true);
                    try {
                      await api(`/patients/${patient.id}`, "DELETE");
                      await onChanged();
                      notify(t("Пациент удалён", "Patient deleted"));
                    } finally {
                      setBusy(false);
                    }
                  },
                );
              }}
            >
              <Trash2 size={17} />
              {t("Удалить пациента", "Delete patient")}
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
