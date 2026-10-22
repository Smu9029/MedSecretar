import React, { useState, useEffect } from "react";
import { Eye, EyeOff } from "./WorkspaceIcons";
import { api } from "./api";
export const defaults = {
  appearance: "system",
  density: "comfortable",
  text_size: "normal",
  auto_suggestions: true,
  reduced_motion: false,
  start_page: "dashboard",
};
export function applyPreferences(p: any) {
  const choice = p.appearance ?? defaults.appearance;
  localStorage.setItem("priem-appearance", choice);
  document.documentElement.dataset.themeChoice = choice;
  document.documentElement.dataset.appearance =
    choice === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "night"
        : "ivory"
      : choice;
  for (const key of ["density", "text_size", "reduced_motion"])
    document.documentElement.setAttribute(
      "data-" + key.replaceAll("_", "-"),
      String(p[key] ?? (defaults as any)[key]),
    );
  window.dispatchEvent(new Event("appearance-applied"));
}
export function PasswordInput({
  label,
  value,
  onChange,
  autoComplete = "current-password",
  minLength = 1,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  autoComplete?: string;
  minLength?: number;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      {label}
      <span className="password-wrap">
        <input
          aria-label={label}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          required
          minLength={minLength}
          maxLength={200}
        />
        <button
          type="button"
          aria-label={
            show
              ? "Скрыть " + label.toLowerCase()
              : "Показать " + label.toLowerCase()
          }
          onClick={() => setShow(!show)}
        >
          {show ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </span>
    </label>
  );
}
export function PasswordStrength({ value }: { value: string }) {
  const score =
    value.length >= 20 ? 3 : value.length >= 12 ? 2 : value.length >= 8 ? 1 : 0;
  return (
    <div className="password-strength">
      <div>
        {[0, 1, 2].map((n) => (
          <i key={n} className={score > n ? "filled" : ""} />
        ))}
      </div>
      <small>
        {value.length < 12
          ? "Не менее 12 символов. Лучше — длинная уникальная фраза."
          : score === 3
            ? "Длинный пароль. Используйте его только здесь."
            : "Достаточная длина. Длинная фраза будет надёжнее."}
      </small>
    </div>
  );
}
export function IdleGuard() {
  useEffect(() => {
    let alive = true,
      last = Date.now(),
      lastCheck = 0,
      minutes = 30;
    api("/auth/security")
      .then((s) => {
        minutes = s.idle_minutes;
      })
      .catch(() => {});
    const clear = () => {
      api("/auth/logout", "POST").catch(() => {});
      window.dispatchEvent(new Event("session-expired"));
    };
    const activity = () => {
      if (Date.now() - last > minutes * 60000) {
        clear();
        return;
      }
      last = Date.now();
      if (Date.now() - lastCheck > 60000) {
        lastCheck = Date.now();
        api("/auth/me").catch((e) => {
          if (e.status === 401) clear();
        });
      }
    };
    const interval = setInterval(() => {
      if (alive && Date.now() - last > minutes * 60000) clear();
      else if (
        alive &&
        Date.now() - lastCheck > 30000 &&
        document.visibilityState === "visible"
      ) {
        lastCheck = Date.now();
        api("/auth/me").catch((e) => {
          if (e.status === 401) clear();
        });
      }
    }, 10000);
    for (const e of ["pointerdown", "keydown", "scroll", "touchstart"])
      window.addEventListener(e, activity, { passive: true });
    const visibility = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - last > minutes * 60000
      )
        clear();
      else if (document.visibilityState === "visible")
        api("/auth/me").catch((e) => {
          if (e.status === 401) clear();
        });
    };
    document.addEventListener("visibilitychange", visibility);
    const setting = (e: any) => {
      minutes = e.detail;
    };
    window.addEventListener("idle-updated", setting);
    return () => {
      alive = false;
      clearInterval(interval);
      for (const e of ["pointerdown", "keydown", "scroll", "touchstart"])
        window.removeEventListener(e, activity);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("idle-updated", setting);
    };
  }, []);
  return null;
}
