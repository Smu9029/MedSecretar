import { useEffect, useId, useRef, useState } from "react";
import { tr, useLanguage } from "./i18n";
import { CalendarDays, ChevronRight } from "./WorkspaceIcons";
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const display = (v: string) => (v ? v.split("-").reverse().join(".") : "");
function parse(v: string) {
  const p = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v);
  if (!p) return "";
  const [, d, m, y] = p,
    iso = `${y}-${m}-${d}`;
  return +y >= 1900 && localDate(new Date(+y, +m - 1, +d)) === iso ? iso : "";
}
export function DateField({
  label,
  value,
  onChange,
  max,
  required = false,
  inputText,
  onInputText,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: string;
  required?: boolean;
  inputText?: string;
  onInputText?: (text: string) => void;
}) {
  const id = useId(),
    { lang } = useLanguage(),
    locale = lang === "en" ? "en-GB" : "ru-RU",
    today = localDate();
  const [localText, setLocalText] = useState(display(value)),
    [blurred, setBlurred] = useState(false),
    [open, setOpen] = useState(false),
    [cursor, setCursor] = useState(value || (max && max < today ? max : today));
  const text = inputText ?? localText;
  const setText = (next: string) => {
    setLocalText(next);
    onInputText?.(next);
  };
  const root = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    toggle = useRef<HTMLButtonElement>(null);
  const [year, month] = cursor.split("-").map(Number),
    lastYear = Number((max || "2100-12-31").slice(0, 4));
  const valid = !text || (!!parse(text) && (!max || parse(text) <= max));
  useEffect(() => {
    setLocalText(display(value));
  }, [value]);
  useEffect(() => {
    input.current?.setCustomValidity(
      valid ? "" : tr("Введите корректную дату в допустимом диапазоне"),
    );
  }, [valid, text, lang]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    const frame = requestAnimationFrame(() => {
      root.current?.querySelector(".date-calendar")?.scrollIntoView({ block: "nearest" });
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);
  const choose = (v: string) => {
    setText(display(v));
    onChange(v);
    setOpen(false);
    toggle.current?.focus();
  };
  const move = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1),
      v = localDate(d);
    if (d.getFullYear() >= 1900 && (!max || v <= max)) setCursor(v);
  };
  return (
    <div
      className="field date-field"
      data-popover-open={open}
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          toggle.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (
          e.relatedTarget &&
          !e.currentTarget.contains(e.relatedTarget as Node)
        )
          setOpen(false);
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="date-input-row">
        <input
          id={id}
          ref={input}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={tr("ДД.ММ.ГГГГ")}
          value={text}
          required={required}
          aria-invalid={!valid}
          aria-describedby={
            !valid && (blurred || text.length === 10)
              ? id + "-error"
              : undefined
          }
          onBlur={() => setBlurred(true)}
          onChange={(e) => {
            setBlurred(false);
            const raw = e.target.value,
              d = raw.replace(/\D/g, "").slice(0, 8),
              next = /^\d{4}-\d{2}-\d{2}$/.test(raw)
                ? display(raw)
                : d.length > 4
                  ? `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}`
                  : d.length > 2
                    ? `${d.slice(0, 2)}.${d.slice(2)}`
                    : d;
            setText(next);
            const p = parse(next);
            if (!next || (p && (!max || p <= max))) onChange(p);
          }}
          onKeyDown={(e) => {
            if (e.altKey && e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
            }
          }}
        />
        <button
          ref={toggle}
          type="button"
          className="date-calendar-toggle"
          aria-label={tr("Выбрать дату")}
          aria-expanded={open}
          aria-controls={id + "-calendar"}
          onClick={() => {
            setCursor(value || (max && max < today ? max : today));
            setOpen(!open);
          }}
        >
          <CalendarDays size={20} />
        </button>
      </div>
      {!valid && (blurred || text.length === 10) && (
        <small className="date-error" id={id + "-error"}>
          {tr("Введите корректную дату в допустимом диапазоне")}
        </small>
      )}
      {open && (
        <section
          id={id + "-calendar"}
          className="date-calendar"
          aria-label={label}
        >
          <div className="date-calendar-heading">
            <button
              type="button"
              aria-label={tr("Предыдущий месяц")}
              disabled={year === 1900 && month === 1}
              onClick={() => move(-1)}
            >
              <ChevronRight size={17} style={{ transform: "rotate(180deg)" }} />
            </button>
            <select
              aria-label={tr("Месяц")}
              value={month}
              onChange={(e) =>
                setCursor(
                  `${year}-${String(e.target.value).padStart(2, "0")}-01`,
                )
              }
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option
                  key={i}
                  value={i + 1}
                  disabled={
                    !!max &&
                    `${year}-${String(i + 1).padStart(2, "0")}-01` > max
                  }
                >
                  {new Date(2024, i, 1).toLocaleDateString(locale, {
                    month: "long",
                  })}
                </option>
              ))}
            </select>
            <select
              aria-label={tr("Год")}
              value={year}
              onChange={(e) => {
                const v = `${e.target.value}-${String(month).padStart(2, "0")}-01`;
                setCursor(max && v > max ? max : v);
              }}
            >
              {Array.from(
                { length: lastYear - 1899 },
                (_, i) => lastYear - i,
              ).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label={tr("Следующий месяц")}
              disabled={
                !!max &&
                `${year}-${String(month).padStart(2, "0")}` >= max.slice(0, 7)
              }
              onClick={() => move(1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="date-weekdays" aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i}>
                {new Date(2024, 0, i + 1).toLocaleDateString(locale, {
                  weekday: "short",
                })}
              </span>
            ))}
          </div>
          <div
            className="date-days"
            role="group"
            aria-label={new Date(year, month - 1, 1).toLocaleDateString(
              locale,
              { month: "long", year: "numeric" },
            )}
          >
            {Array.from(
              { length: (new Date(year, month - 1, 1).getDay() + 6) % 7 },
              (_, i) => (
                <span key={"empty" + i} />
              ),
            )}
            {Array.from(
              { length: new Date(year, month, 0).getDate() },
              (_, i) => {
                const v = `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
                return (
                  <button
                    key={v}
                    type="button"
                    data-date={v}
                    tabIndex={v === cursor ? 0 : -1}
                    aria-label={new Date(
                      year,
                      month - 1,
                      i + 1,
                    ).toLocaleDateString(locale, {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                    aria-pressed={value === v}
                    aria-current={today === v ? "date" : undefined}
                    disabled={!!max && v > max}
                    onClick={() => choose(v)}
                    onKeyDown={(e) => {
                      const delta = (
                        {
                          ArrowLeft: -1,
                          ArrowRight: 1,
                          ArrowUp: -7,
                          ArrowDown: 7,
                        } as Record<string, number>
                      )[e.key];
                      if (!delta) return;
                      e.preventDefault();
                      const next = localDate(
                        new Date(year, month - 1, i + 1 + delta),
                      );
                      if (next < "1900-01-01" || (max && next > max)) return;
                      setCursor(next);
                      requestAnimationFrame(() =>
                        root.current
                          ?.querySelector<HTMLButtonElement>(
                            `[data-date="${next}"]`,
                          )
                          ?.focus(),
                      );
                    }}
                  >
                    {i + 1}
                  </button>
                );
              },
            )}
          </div>
          <div className="date-calendar-footer">
            <button
              type="button"
              disabled={!!max && today > max}
              onClick={() => choose(today)}
            >
              {tr("Сегодня")}
            </button>
            <button type="button" onClick={() => choose("")}>
              {tr("Очистить")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
