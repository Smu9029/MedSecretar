import React, { useState } from "react";
import { ArrowRight, LockKeyhole } from "./WorkspaceIcons";
import { api } from "./api";
import { PasswordInput, PasswordStrength } from "./account-utils";
export default function Login({
  onLogin,
  onBack,
  notify,
}: {
  onLogin: () => Promise<void>;
  onBack: () => void;
  notify: (s: string, error?: boolean) => void;
}) {
  const [username, setUsername] = useState("doctor"),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [mode, setMode] = useState("login"),
    [next, setNext] = useState(""),
    [confirm, setConfirm] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="login-page">
      <div className="login-decoration">
        <span className="account-brand">
          приём<span>®</span>
        </span>
        <div>
          <span className="eyebrow">ЧАСТНАЯ ПРАКТИКА. ЯСНЫЙ ПОРЯДОК.</span>
          <h1>
            Больше времени
            <br />
            для человека.
            <br />
            <em>
              Меньше забот
              <br />о документах.
            </em>
          </h1>
          <p>Ваше пространство для внимательной работы.</p>
        </div>
        <span className="login-footer">
          <LockKeyhole size={16} />
          Локальное рабочее место врача
        </span>
      </div>
      <div className="login-side">
        <button className="text-button" onClick={onBack}>
          ← На сайт
        </button>
        <form
          className="login-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (mode === "recover" && next !== confirm) {
              notify("Пароли не совпадают", true);
              return;
            }
            setBusy(true);
            try {
              if (mode === "login") {
                await api("/auth/login", "POST", { username, password, code });
                await onLogin();
              } else {
                await api("/auth/recover", "POST", {
                  username,
                  code,
                  new: next,
                });
                setMode("login");
                setCode("");
                setPassword("");
                setNext("");
                setConfirm("");
                notify(
                  "Доступ восстановлен. Двухэтапный вход сброшен. Войдите с новым паролем.",
                );
              }
            } catch (err: any) {
              notify(err.message, true);
            } finally {
              setBusy(false);
            }
          }}
        >
          <span className="eyebrow">ВАШЕ РАБОЧЕЕ ПРОСТРАНСТВО</span>
          <h2>{mode === "login" ? "С возвращением." : "Вернуть доступ."}</h2>
          <p>
            {mode === "login"
              ? "Войдите, чтобы продолжить работу."
              : "Используйте один из резервных кодов, сохранённых в личном кабинете."}
          </p>
          <label className="field">
            Логин
            <input
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              maxLength={100}
            />
          </label>
          {mode === "login" ? (
            <>
              <PasswordInput
                label="Пароль"
                value={password}
                onChange={setPassword}
              />
              <details className="login-factor">
                <summary>Двухэтапный вход</summary>
                <label className="field">
                  Код аутентификатора или резервный код
                  <input
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    maxLength={100}
                  />
                </label>
              </details>
            </>
          ) : (
            <>
              <label className="field">
                Резервный код
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="off"
                  required
                  maxLength={100}
                />
              </label>
              <PasswordInput
                label="Новый пароль"
                value={next}
                onChange={setNext}
                autoComplete="new-password"
                minLength={12}
              />
              <PasswordStrength value={next} />
              <PasswordInput
                label="Повторите пароль"
                value={confirm}
                onChange={setConfirm}
                autoComplete="new-password"
                minLength={12}
              />
              <p className="hint">
                Восстановление завершит все сессии и сбросит двухэтапный вход.
                Код можно использовать один раз. Отправка писем и SMS не
                подключена.
              </p>
            </>
          )}
          <button className="button primary full-width" disabled={busy}>
            {busy
              ? "Подождите…"
              : mode === "login"
                ? "Войти"
                : "Восстановить доступ"}
            <ArrowRight size={17} />
          </button>
          <button
            className="text-button login-recover"
            type="button"
            onClick={() => {
              setMode(mode === "login" ? "recover" : "login");
              setCode("");
            }}
          >
            {mode === "login" ? "Забыли пароль?" : "Вернуться ко входу"}
          </button>
          {mode === "login" && (
            <details className="login-demo-details">
              <summary>Учебный доступ</summary>
              <p>
                Начальный логин: doctor
                <br />
                Начальный пароль: PriemDemo2026!
              </p>
              <p>Если вы изменили учётные данные, используйте свои.</p>
            </details>
          )}
        </form>
        <span className="subtle">Приём · Private workspace</span>
      </div>
    </div>
  );
}
