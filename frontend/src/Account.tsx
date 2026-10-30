import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  UserRound,
  ShieldCheck,
  Palette,
  KeyRound,
  Monitor,
  Check,
  Download,
  LogOut,
  ArrowUpRight,
  Copy,
  Smartphone,
  FileText,
} from "./WorkspaceIcons";
import { api } from "./api";
import LegalNotice from "./LegalNotice";
import {
  PasswordInput,
  PasswordStrength,
  defaults,
  applyPreferences,
} from "./account-utils";
const sectionNames = [
  ["profile", "Профиль", UserRound],
  ["security", "Безопасность", ShieldCheck],
  ["appearance", "Оформление", Palette],
  ["legal", "Положения", FileText],
] as const;
export default function Account({
  profile,
  update,
  lang,
  changeLang,
  notify,
  refresh,
  logout,
  install,
}: any) {
  const [tab, setTab] = useState("profile"),
    [form, setForm] = useState<any>(profile),
    [sec, setSec] = useState<any>(null),
    [prefs, setPrefs] = useState<any>(defaults),
    [busy, setBusy] = useState(false),
    [current, setCurrent] = useState(""),
    [next, setNext] = useState(""),
    [repeat, setRepeat] = useState(""),
    [factor, setFactor] = useState(""),
    [username, setUsername] = useState(""),
    [codes, setCodes] = useState<string[]>([]),
    [setup, setSetup] = useState<any>(null),
    [verify, setVerify] = useState("");
  const [aboutOpen, setAboutOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const [indicator, setIndicator] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => {
      const active = nav.querySelector<HTMLButtonElement>("button.active");
      if (active)
        setIndicator({
          left: active.offsetLeft,
          top: active.offsetTop,
          width: active.offsetWidth,
          height: active.offsetHeight,
        });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [tab]);
  function clearCredentials() {
    setCurrent("");
    setNext("");
    setRepeat("");
    setFactor("");
  }
  const [recoveryConfirm, setRecoveryConfirm] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryFactor, setRecoveryFactor] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  function closeRecovery() {
    setRecoveryConfirm(false);
    setRecoveryPassword("");
    setRecoveryFactor("");
    setRecoveryError("");
  }
  useEffect(() => setForm(profile), [JSON.stringify(profile)]);
  async function load() {
    const [s, p] = await Promise.all([
      api("/auth/security"),
      api("/preferences"),
    ]);
    setSec(s);
    setUsername(s.username);
    setPrefs(p);
  }
  useEffect(() => {
    load().catch((e: any) => notify(e.message, true));
  }, []);
  useEffect(() => {
    const sync = (event: Event) => setPrefs((event as CustomEvent).detail);
    window.addEventListener("preferences-updated", sync);
    return () => window.removeEventListener("preferences-updated", sync);
  }, []);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  const credentials = { current, code: factor };
  const initials = (form.doctor_name || "Врач")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s: string) => s[0])
    .join("");
  async function preference(next: any) {
    await api("/preferences", "PUT", next);
    setPrefs(next);
    applyPreferences(next);
    window.dispatchEvent(
      new CustomEvent("preferences-updated", { detail: next }),
    );
    notify("Оформление сохранено");
  }
  function downloadCodes() {
    const blob = new Blob(
      [
        "Приём — резервные коды доступа\nХраните отдельно от устройства. Каждый код используется один раз.\n\n" +
          codes.join("\n"),
      ],
      { type: "text/plain;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = "priem-recovery-codes.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  return (
    <div className="account-page">
      <header className="account-heading">
        <h1>Настройки</h1>
      </header>
      <div className="account-workbench">
        <aside className="account-navigation">
          <div className="account-identity">
            <div className="account-monogram">{initials}</div>
            <div>
              <h2>{profile.doctor_name || "Ваш профиль"}</h2>
              <p>{profile.specialty || "Врач"}</p>
            </div>
          </div>
          <nav
            ref={navRef}
            className="account-tabs"
            aria-label="Разделы личного кабинета"
          >
            <span
              className="account-tab-indicator"
              style={indicator}
              aria-hidden="true"
            />
            {sectionNames.map(([id, title, Icon]) => (
              <button
                key={id}
                className={tab === id ? "active" : ""}
                aria-pressed={tab === id}
                onClick={() => {
                  setTab(id);
                  closeRecovery();
                  clearCredentials();
                }}
              >
                <Icon size={17} />
                {title}
              </button>
            ))}
          </nav>
        </aside>
        <div className={"account-panel" + (tab === "profile" ? " account-panel-profile" : "")} key={tab}>
          {tab === "profile" && (
            <div className="account-layout account-layout-minimal">
              <section className="account-card">
                <div className="account-card-heading">
                  <div>
                    <h2>Профессиональный профиль</h2>
                  </div>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      const p = await api("/profile", "PUT", form);
                      update(p);
                      await refresh();
                      notify("Профиль сохранён");
                    });
                  }}
                >
                  <div className="account-fields">
                    {[
                      ["doctor_name", "Имя и фамилия", true],
                      ["specialty", "Специальность", true],
                      ["position", "Должность", true],
                      ["clinic_name", "Клиника", true],
                      ["email", "Рабочая почта", false],
                      ["phone", "Телефон", false],
                      ["clinic_address", "Адрес клиники", false],
                      ["signature_text", "Строка подписи в документах", false],
                    ].map(([key, label, required]) => (
                      <label className="field" key={String(key)}>
                        <span className="profile-field-title">
                          {label}
                          {required && (
                            <span
                              className="profile-required"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </span>
                        <input
                          type={
                            key === "email"
                              ? "email"
                              : key === "phone"
                                ? "tel"
                                : "text"
                          }
                          value={form[String(key)] || ""}
                          onChange={(e) =>
                            setForm({ ...form, [String(key)]: e.target.value })
                          }
                          required={Boolean(required)}
                          maxLength={
                            key === "clinic_address" || key === "signature_text"
                              ? 300
                              : key === "specialty" || key === "position"
                                ? 150
                                : key === "phone"
                                  ? 50
                                  : 200
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <div
                    className={"profile-about" + (aboutOpen ? " is-open" : "")}
                  >
                    <button
                      type="button"
                      className="profile-about-toggle"
                      aria-expanded={aboutOpen}
                      aria-controls="profile-about-content"
                      onClick={() => setAboutOpen(!aboutOpen)}
                    >
                      <span>О себе</span>
                      <span className="profile-about-symbol" aria-hidden="true">
                        +
                      </span>
                    </button>
                    <div
                      id="profile-about-content"
                      className="profile-about-content"
                      inert={!aboutOpen}
                    >
                      <div className="profile-about-inner">
                        <label className="field">
                          <span className="sr-only">О себе</span>
                          <textarea
                            value={form.about || ""}
                            onChange={(e) =>
                              setForm({ ...form, about: e.target.value })
                            }
                            maxLength={1500}
                            rows={3}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                  <button className="button primary" disabled={busy}>
                    Сохранить профиль
                    <Check size={16} />
                  </button>
                </form>
              </section>
            </div>
          )}
          {tab === "security" && sec && (
            <div className="account-security">
              <div className="security-overview">
                <ShieldCheck size={17} />
                <span>
                  {sec.totp_enabled
                    ? "Двухэтапный вход включён"
                    : "Вход защищён паролем"}
                </span>
              </div>
              <div className="account-columns">
                <details
                  className="account-card account-disclosure"
                  onToggle={(event) => {
                    if (!event.currentTarget.open) clearCredentials();
                  }}
                >
                  <summary>
                    <KeyRound size={20} />
                    <span>
                      Логин и пароль<small>{sec.username}</small>
                    </span>
                  </summary>
                  <div className="account-disclosure-body">
                    <PasswordInput
                      label="Текущий пароль"
                      value={current}
                      onChange={setCurrent}
                    />
                    {sec.totp_enabled && (
                      <label className="field">
                        Код второго этапа
                        <input
                          value={factor}
                          onChange={(e) => setFactor(e.target.value)}
                          autoComplete="one-time-code"
                          maxLength={100}
                        />
                      </label>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        run(async () => {
                          await api("/auth/username", "PUT", {
                            ...credentials,
                            username,
                          });
                          await load();
                          notify("Логин изменён. Другие сессии завершены.");
                          setCurrent("");
                          setFactor("");
                        });
                      }}
                    >
                      <label className="field">
                        Логин
                        <input
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          required
                          pattern="[A-Za-z0-9_.\-]{3,64}"
                          maxLength={64}
                          autoComplete="username"
                        />
                      </label>
                      <button className="button" disabled={busy || !current}>
                        Изменить логин
                      </button>
                    </form>
                    <hr />
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (next !== repeat) {
                          notify("Пароли не совпадают", true);
                          return;
                        }
                        run(async () => {
                          await api("/auth/password", "POST", {
                            ...credentials,
                            new: next,
                          });
                          notify("Пароль изменён. Войдите с новым паролем.");
                          logout();
                        });
                      }}
                    >
                      <PasswordInput
                        label="Новый пароль"
                        value={next}
                        onChange={setNext}
                        autoComplete="new-password"
                        minLength={12}
                      />
                      <PasswordStrength value={next} />
                      <PasswordInput
                        label="Повторите новый пароль"
                        value={repeat}
                        onChange={setRepeat}
                        autoComplete="new-password"
                        minLength={12}
                      />
                      <p className="hint">
                        После смены пароля все сессии завершатся.
                      </p>
                      <button
                        className="button primary"
                        disabled={busy || !current}
                      >
                        Изменить пароль
                      </button>
                    </form>
                  </div>
                </details>
                <div className="account-stack">
                  <details
                    className="account-card account-disclosure"
                    onToggle={(event) => {
                      if (!event.currentTarget.open) clearCredentials();
                    }}
                  >
                    <summary>
                      <Smartphone size={20} />
                      <span>
                        Двухэтапный вход
                        <small>
                          {sec.totp_enabled ? "Включён" : "Не подключён"}
                        </small>
                      </span>
                    </summary>
                    <div className="account-disclosure-body">
                      <p className="hint">
                        Для подключения сначала сохраните резервные коды.
                      </p>
                      <PasswordInput
                        label="Пароль для двухэтапного входа"
                        value={current}
                        onChange={setCurrent}
                      />
                      {sec.totp_enabled && (
                        <label className="field">
                          Код аутентификатора или резервный код
                          <input
                            value={factor}
                            onChange={(event) => setFactor(event.target.value)}
                            autoComplete="one-time-code"
                            maxLength={100}
                          />
                        </label>
                      )}
                      {setup ? (
                        <div className="totp-setup">
                          <p>
                            Добавьте новую запись в аутентификатор: ключ
                            вручную, TOTP, 6 цифр, 30 секунд.
                          </p>
                          <code>{setup.secret}</code>
                          <button
                            className="text-button"
                            onClick={() =>
                              run(async () => {
                                await navigator.clipboard.writeText(
                                  setup.secret,
                                );
                                notify("Ключ скопирован");
                              })
                            }
                          >
                            <Copy size={14} />
                            Скопировать ключ
                          </button>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              run(async () => {
                                await api("/auth/totp/confirm", "POST", {
                                  code: verify,
                                });
                                setSetup(null);
                                setVerify("");
                                setCurrent("");
                                await load();
                                notify("Двухэтапный вход включён");
                              });
                            }}
                          >
                            <label className="field">
                              Код из аутентификатора
                              <input
                                inputMode="numeric"
                                pattern="[0-9]{6}"
                                maxLength={6}
                                value={verify}
                                onChange={(e) => setVerify(e.target.value)}
                                required
                                autoComplete="one-time-code"
                              />
                            </label>
                            <button className="button primary" disabled={busy}>
                              Подтвердить подключение
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => setSetup(null)}
                            >
                              Отмена
                            </button>
                          </form>
                        </div>
                      ) : (
                        <button
                          className="button"
                          disabled={
                            busy ||
                            !current ||
                            (!sec.totp_enabled && !sec.recovery_remaining)
                          }
                          onClick={() =>
                            run(async () => {
                              if (sec.totp_enabled) {
                                if (
                                  !window.confirm("Отключить двухэтапный вход?")
                                )
                                  return;
                                await api(
                                  "/auth/totp/disable",
                                  "POST",
                                  credentials,
                                );
                                setCurrent("");
                                setFactor("");
                                await load();
                                notify("Двухэтапный вход отключён");
                              } else
                                setSetup(
                                  await api(
                                    "/auth/totp/setup",
                                    "POST",
                                    credentials,
                                  ),
                                );
                            })
                          }
                        >
                          {sec.totp_enabled
                            ? "Отключить"
                            : "Подключить аутентификатор"}
                        </button>
                      )}
                    </div>
                  </details>
                  <details
                    className="account-card account-recovery account-disclosure"
                    onToggle={(event) => {
                      if (!event.currentTarget.open) closeRecovery();
                    }}
                  >
                    <summary>
                      <KeyRound size={20} />
                      <span>
                        Резервные коды
                        <small>
                          {sec.recovery_remaining
                            ? `Осталось: ${sec.recovery_remaining}`
                            : "Ещё не созданы"}
                        </small>
                      </span>
                    </summary>
                    <p className="hint">
                      8 одноразовых кодов. Сохраните их после создания —
                      повторно они не показываются.
                    </p>
                    {codes.length > 0 ? (
                      <div className="recovery-sheet">
                        <div>
                          {codes.map((code) => (
                            <code key={code}>{code}</code>
                          ))}
                        </div>
                        <button className="button" onClick={downloadCodes}>
                          <Download size={15} />
                          Сохранить коды
                        </button>
                        <button
                          className="text-button"
                          onClick={() => setCodes([])}
                        >
                          Я сохранил, скрыть
                        </button>
                      </div>
                    ) : recoveryConfirm ? (
                      <form
                        className="recovery-confirm"
                        onSubmit={(event) => {
                          event.preventDefault();
                          run(async () => {
                            setRecoveryError("");
                            if (
                              sec.recovery_remaining &&
                              !window.confirm(
                                "Создать новый набор? Прежние резервные коды перестанут действовать.",
                              )
                            )
                              return;
                            try {
                              const result = await api(
                                "/auth/recovery-codes",
                                "POST",
                                {
                                  current: recoveryPassword,
                                  code: recoveryFactor,
                                },
                              );
                              setCodes(result.codes);
                              closeRecovery();
                              await load();
                            } catch (error) {
                              setRecoveryError(
                                error instanceof Error
                                  ? error.message
                                  : "Не удалось создать коды. Попробуйте ещё раз.",
                              );
                            }
                          });
                        }}
                      >
                        <PasswordInput
                          label="Пароль для создания кодов"
                          value={recoveryPassword}
                          onChange={setRecoveryPassword}
                        />
                        {sec.totp_enabled && (
                          <label className="field">
                            Код аутентификатора или резервный код
                            <input
                              value={recoveryFactor}
                              onChange={(event) =>
                                setRecoveryFactor(event.target.value)
                              }
                              autoComplete="one-time-code"
                              maxLength={100}
                              required
                            />
                          </label>
                        )}
                        {recoveryError && (
                          <p className="recovery-error" role="alert">
                            {recoveryError}
                          </p>
                        )}
                        <div className="recovery-confirm-actions">
                          <button
                            className="button primary"
                            disabled={
                              busy ||
                              !recoveryPassword ||
                              (sec.totp_enabled && !recoveryFactor)
                            }
                          >
                            {busy ? "Создаём…" : "Подтвердить и создать"}
                          </button>
                          <button
                            type="button"
                            className="button"
                            disabled={busy}
                            onClick={closeRecovery}
                          >
                            Отмена
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() => {
                          setRecoveryError("");
                          setRecoveryConfirm(true);
                        }}
                      >
                        {sec.recovery_remaining
                          ? "Создать новые коды"
                          : "Создать резервные коды"}
                      </button>
                    )}
                  </details>
                </div>
              </div>
              <section className="account-card">
                <div className="account-card-heading">
                  <Monitor size={20} />
                  <div>
                    <h2>Устройства и сессии</h2>
                  </div>
                  <button
                    className="button"
                    disabled={busy || sec.sessions.length < 2}
                    onClick={() =>
                      run(async () => {
                        await api("/auth/sessions/revoke-others", "POST");
                        await load();
                        notify("Другие сессии завершены");
                      })
                    }
                  >
                    Завершить другие
                  </button>
                </div>
                <div className="account-session-settings">
                  <label className="field inline-setting">
                    Выход при бездействии
                    <select
                      aria-label="Выход при бездействии"
                      value={sec.idle_minutes}
                      onChange={(e) =>
                        run(async () => {
                          const idle_minutes = Number(e.target.value);
                          await api("/auth/security", "PUT", { idle_minutes });
                          setSec({ ...sec, idle_minutes });
                          window.dispatchEvent(
                            new CustomEvent("idle-updated", {
                              detail: idle_minutes,
                            }),
                          );
                          notify("Время выхода сохранено");
                        })
                      }
                    >
                      {[5, 15, 30, 60, 120, 240].map((v) => (
                        <option key={v} value={v}>
                          {v < 60
                            ? `${v} минут`
                            : v === 60
                              ? "1 час"
                              : `${v / 60} часа`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="account-session-limit">
                    <span>Срок сессии</span>
                    <strong>До 12 часов</strong>
                  </div>
                </div>
                <div className="session-list">
                  {sec.sessions.map((s: any) => (
                    <div key={s.id}>
                      <Monitor size={20} />
                      <div>
                        <strong>
                          {s.agent.includes("Chrome")
                            ? "Chrome"
                            : s.agent.includes("Safari")
                              ? "Safari"
                              : s.agent || "Браузер"}
                          {s.current && (
                            <span className="account-pill">Это устройство</span>
                          )}
                        </strong>
                        <p>
                          Вход:{" "}
                          {new Date(s.created * 1000).toLocaleString("ru-RU")} ·
                          Активность:{" "}
                          {new Date(s.last_seen * 1000).toLocaleTimeString(
                            "ru-RU",
                          )}
                        </p>
                      </div>
                      <button
                        className="icon-button"
                        aria-label={
                          s.current
                            ? "Выйти на этом устройстве"
                            : "Завершить сессию"
                        }
                        onClick={() =>
                          run(async () => {
                            await api("/auth/sessions/" + s.id, "DELETE");
                            if (s.current) logout();
                            else await load();
                          })
                        }
                      >
                        <LogOut size={17} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
          {tab === "appearance" && (
            <div className="account-layout account-layout-minimal">
              <section className="account-card">
                <fieldset
                  disabled={busy}
                  className="account-preferences-controls"
                >
                  <h2>Ваше оформление</h2>
                  <p className="hint">
                    Выберите палитру и удобный размер интерфейса.
                  </p>
                  <div className="theme-options">
                    {[
                      ["system", "Как на устройстве"],
                      ["ivory", "Светлая"],
                      ["night", "Тёмная"],
                    ].map(([v, title]) => (
                      <button
                        key={v}
                        className={
                          "theme-option " +
                          v +
                          (prefs.appearance === v ? " selected" : "")
                        }
                        aria-pressed={prefs.appearance === v}
                        onClick={() =>
                          run(() => preference({ ...prefs, appearance: v }))
                        }
                      >
                        <span className="theme-mini">
                          <i />
                          <b />
                          <b />
                        </span>
                        <span>
                          {title}
                          {prefs.appearance === v && <Check size={14} />}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="account-fields">
                    <label className="field">
                      Плотность
                      <select
                        aria-label="Плотность"
                        value={prefs.density}
                        onChange={(e) =>
                          run(() =>
                            preference({ ...prefs, density: e.target.value }),
                          )
                        }
                      >
                        <option value="comfortable">Свободная</option>
                        <option value="compact">Компактная</option>
                      </select>
                    </label>
                    <label className="field">
                      Размер текста
                      <select
                        aria-label="Размер текста"
                        value={prefs.text_size}
                        onChange={(e) =>
                          run(() =>
                            preference({ ...prefs, text_size: e.target.value }),
                          )
                        }
                      >
                        <option value="normal">Обычный</option>
                        <option value="large">Увеличенный</option>
                      </select>
                    </label>
                    <label className="field">
                      Стартовая страница
                      <select
                        aria-label="Стартовая страница"
                        value={prefs.start_page}
                        onChange={(e) =>
                          run(() =>
                            preference({
                              ...prefs,
                              start_page: e.target.value,
                            }),
                          )
                        }
                      >
                        <option value="dashboard">Обзор</option>
                        <option value="encounters">Приёмы</option>
                        <option value="library">Бланки</option>
                      </select>
                    </label>
                    <label className="field">
                      Язык интерфейса
                      <button
                        type="button"
                        className="button"
                        onClick={changeLang}
                      >
                        {lang === "ru"
                          ? "Русский → English"
                          : "English → Русский"}
                      </button>
                    </label>
                  </div>
                  <label className="account-toggle">
                    <div>
                      <strong>Предлагать документы после разбора</strong>
                      <p>
                        Открывать окно с заполненными вариантами автоматически.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.auto_suggestions}
                      onChange={(e) =>
                        run(() =>
                          preference({
                            ...prefs,
                            auto_suggestions: e.target.checked,
                          }),
                        )
                      }
                    />
                  </label>
                  <label className="account-toggle">
                    <div>
                      <strong>Меньше анимации</strong>
                      <p>Спокойные переходы между состояниями.</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.reduced_motion}
                      onChange={(e) =>
                        run(() =>
                          preference({
                            ...prefs,
                            reduced_motion: e.target.checked,
                          }),
                        )
                      }
                    />
                  </label>
                </fieldset>
                <div className="account-appearance-actions">
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => run(() => preference(defaults))}
                  >
                    Вернуть исходное оформление
                  </button>
                  {install && (
                    <button className="button" onClick={install}>
                      Установить приложение
                      <ArrowUpRight size={16} />
                    </button>
                  )}
                </div>
              </section>
            </div>
          )}

          {tab === "legal" && (
            <section className="account-card account-legal">
              <LegalNotice compact expanded />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
