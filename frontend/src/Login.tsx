import { L, tr, useLanguage } from "./i18n";
import { useState } from "react";
import { ArrowRight, LockKeyhole } from "./WorkspaceIcons";
import { api } from "./api";
import { PasswordInput, PasswordStrength } from "./account-utils";
export default function Login({
  onLogin,
  onBack,
  notify,
  onBusyChange,
}: {
  onBusyChange?: (busy: boolean) => void;
  onLogin: () => Promise<void>;
  onBack?: () => void;
  notify: (s: string, error?: boolean) => void;
}) {
  const { lang, changeLang } = useLanguage();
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
          <L text="приём" />
          <span>®</span>
        </span>
        <div>
          <h1>
            <L text="Больше времени" />
            <br />
            <L text="для человека." />
            <br />
            <em>
              <L text="Меньше забот" />
              <br />
              <L text="о документах." />
            </em>
          </h1>
        </div>
        <span className="login-footer">
          <LockKeyhole size={16} />
          <L text="Доступ только для вас" />
        </span>
      </div>
      <div className="login-side">
        <div className="login-language-row">
          <button
            type="button"
            className="language-button"
            onClick={changeLang}
            aria-label={tr("Сменить язык")}
          >
            {lang.toUpperCase()}
          </button>
        </div>
        {onBack && (
          <button className="text-button" onClick={onBack}>
            <L text="← На сайт" />
          </button>
        )}
        <form
          className="login-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (mode === "recover" && next !== confirm) {
              notify("Пароли не совпадают", true);
              return;
            }
            setBusy(true);
            onBusyChange?.(true);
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
                  tr(
                    "Доступ восстановлен. Двухэтапный вход сброшен. Войдите с новым паролем.",
                  ),
                );
              }
            } catch (err: any) {
              notify(err.message, true);
            } finally {
              setBusy(false);
              onBusyChange?.(false);
            }
          }}
        >
          <h2>
            {mode === "login" ? tr("С возвращением.") : tr("Вернуть доступ.")}
          </h2>
          <p>
            {mode === "login"
              ? tr("Войдите, чтобы продолжить работу.")
              : tr(
                  "Используйте один из резервных кодов, сохранённых в личном кабинете.",
                )}
          </p>
          <label className="field">
            <L text="Логин" />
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
                label={tr("Пароль")}
                value={password}
                onChange={setPassword}
              />
              <details className="login-factor">
                <summary>
                  <L text="Двухэтапный вход" />
                </summary>
                <label className="field">
                  <L text="Код аутентификатора или резервный код" />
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
                <L text="Резервный код" />
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="off"
                  required
                  maxLength={100}
                />
              </label>
              <PasswordInput
                label={tr("Новый пароль")}
                value={next}
                onChange={setNext}
                autoComplete="new-password"
                minLength={12}
              />
              <PasswordStrength value={next} />
              <PasswordInput
                label={tr("Повторите пароль")}
                value={confirm}
                onChange={setConfirm}
                autoComplete="new-password"
                minLength={12}
              />
              <p className="hint">
                <L text="Восстановление завершит все сессии и сбросит двухэтапный вход. Код можно использовать один раз. Отправка писем и SMS не подключена." />
              </p>
            </>
          )}
          <button className="button primary full-width" disabled={busy}>
            {busy
              ? tr("Подождите…")
              : mode === "login"
                ? tr("Войти")
                : tr("Восстановить доступ")}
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
            {mode === "login" ? tr("Забыли пароль?") : tr("Вернуться ко входу")}
          </button>
        </form>
        <span className="subtle">
          <L text="Приём · Private workspace" />
        </span>
      </div>
    </div>
  );
}
