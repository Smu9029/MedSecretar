import React, { useState, useEffect } from "react";
import {
  UserRound,
  ShieldCheck,
  Palette,
  Database,
  KeyRound,
  Monitor,
  Check,
  Download,
  LogOut,
  ArrowUpRight,
  Copy,
  Smartphone,
} from "./WorkspaceIcons";
import { api, download } from "./api";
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
  ["data", "Данные и история", Database],
] as const;
const actionLabels: Record<string, string> = {
  login: "Вход в рабочее место",
  password_changed: "Изменён пароль",
  profile_updated: "Обновлён профиль",
  username_changed: "Изменён логин",
  account_recovered: "Восстановлен доступ",
  totp_enabled: "Включён двухэтапный вход",
  totp_disabled: "Отключён двухэтапный вход",
  recovery_codes_created: "Созданы резервные коды",
  other_sessions_revoked: "Завершены другие сессии",
  session_revoked: "Завершена сессия",
  security_updated: "Обновлены настройки безопасности",
  preferences_updated: "Обновлено оформление",
  proposal_accepted: "Создан предложенный документ",
  proposal_rejected: "Отклонено предложение",
  document_reviewed: "Подтверждён документ",
};
export default function Account({
  profile,
  update,
  lang,
  changeLang,
  notify,
  refresh,
  ask,
  logout,
  install,
}: any) {
  const [tab, setTab] = useState("profile"),
    [form, setForm] = useState<any>(profile),
    [sec, setSec] = useState<any>(null),
    [prefs, setPrefs] = useState<any>(defaults),
    [audit, setAudit] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [current, setCurrent] = useState(""),
    [next, setNext] = useState(""),
    [repeat, setRepeat] = useState(""),
    [factor, setFactor] = useState(""),
    [username, setUsername] = useState(""),
    [codes, setCodes] = useState<string[]>([]),
    [setup, setSetup] = useState<any>(null),
    [verify, setVerify] = useState("");
  useEffect(() => setForm(profile), [JSON.stringify(profile)]);
  async function load() {
    const [s, p, a] = await Promise.all([
      api("/auth/security"),
      api("/preferences"),
      api("/audit"),
    ]);
    setSec(s);
    setUsername(s.username);
    setPrefs(p);
    setAudit(a);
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
        <h1>Личный кабинет</h1>
        <p>Профиль, безопасность и оформление.</p>
      </header>
      <section className="account-identity">
        <div className="account-monogram">{initials}</div>
        <div>
          <h2>{profile.doctor_name || "Ваш профиль"}</h2>
          <p>
            {profile.specialty || "Врач"}
            <span>·</span>
            {profile.clinic_name}
          </p>
        </div>
        <span className="account-private">
          <ShieldCheck size={16} />
          Личное рабочее место
        </span>
      </section>
      <nav className="account-tabs" aria-label="Разделы личного кабинета">
        {sectionNames.map(([id, title, Icon]) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            <Icon size={17} />
            {title}
          </button>
        ))}
      </nav>
      {tab === "profile" && (
        <div className="account-layout">
          <section className="account-card">
            <div className="account-card-heading">
              <span className="account-number">01</span>
              <div>
                <h2>Профессиональный профиль</h2>
                <p>Реквизиты подставляются в новые документы.</p>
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
                  ["specialty", "Специальность", false],
                  ["position", "Должность", false],
                  ["clinic_name", "Клиника", true],
                  ["email", "Рабочая почта", false],
                  ["phone", "Телефон", false],
                  ["clinic_address", "Адрес клиники", false],
                  ["signature_text", "Строка подписи в документах", false],
                ].map(([key, label, required]) => (
                  <label className="field" key={String(key)}>
                    {label}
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
              <label className="field">
                О себе
                <textarea
                  value={form.about || ""}
                  onChange={(e) => setForm({ ...form, about: e.target.value })}
                  maxLength={1500}
                  rows={3}
                />
              </label>
              <button className="button primary" disabled={busy}>
                Сохранить профиль
                <Check size={16} />
              </button>
            </form>
          </section>
          <aside className="account-aside">
            <span className="eyebrow">ВАША ПРАКТИКА</span>
            <h3>
              Точность начинается
              <br />
              <em>с деталей.</em>
            </h3>
            <p>
              Имя, клиника и строка подписи будут доступны в новых документах.
              Уже проверенные версии сохраняют прежние реквизиты.
            </p>
            <p>
              Рабочая почта — реквизит профиля. Письма для входа и
              восстановления не отправляются.
            </p>
          </aside>
        </div>
      )}
      {tab === "security" && sec && (
        <div className="account-security">
          <div className="security-summary">
            <div>
              <ShieldCheck size={25} />
              <h3>Контроль доступа</h3>
              <p>
                {sec.totp_enabled
                  ? "Двухэтапный вход включён"
                  : "Вход защищён паролем"}
              </p>
            </div>
            <div>
              <strong>{sec.sessions.length}</strong>
              <span>активных сессий</span>
            </div>
            <div>
              <strong>{sec.recovery_remaining}</strong>
              <span>резервных кодов</span>
            </div>
          </div>
          <div className="account-columns">
            <section className="account-card">
              <div className="account-card-heading">
                <KeyRound size={20} />
                <div>
                  <h2>Логин и пароль</h2>
                  <p>Для изменений подтвердите текущий доступ.</p>
                </div>
              </div>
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
                <button className="button primary" disabled={busy || !current}>
                  Изменить пароль
                </button>
              </form>
            </section>
            <div className="account-stack">
              <section className="account-card">
                <div className="account-card-heading">
                  <Smartphone size={20} />
                  <div>
                    <h2>Двухэтапный вход</h2>
                    <p>Код из приложения-аутентификатора.</p>
                  </div>
                  <span className="account-pill">
                    {sec.totp_enabled ? "Включён" : "Не подключён"}
                  </span>
                </div>
                <p className="hint">
                  Подходит любое приложение с TOTP. Сначала сохраните резервные
                  коды, чтобы восстановить доступ при потере устройства.
                </p>
                {setup ? (
                  <div className="totp-setup">
                    <p>
                      Добавьте новую запись в аутентификатор: ключ вручную,
                      TOTP, 6 цифр, 30 секунд.
                    </p>
                    <code>{setup.secret}</code>
                    <button
                      className="text-button"
                      onClick={() =>
                        run(async () => {
                          await navigator.clipboard.writeText(setup.secret);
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
                          if (!window.confirm("Отключить двухэтапный вход?"))
                            return;
                          await api("/auth/totp/disable", "POST", credentials);
                          setCurrent("");
                          setFactor("");
                          await load();
                          notify("Двухэтапный вход отключён");
                        } else
                          setSetup(
                            await api("/auth/totp/setup", "POST", credentials),
                          );
                      })
                    }
                  >
                    {sec.totp_enabled
                      ? "Отключить"
                      : "Подключить аутентификатор"}
                  </button>
                )}
              </section>
              <section className="account-card">
                <h2>Резервные коды</h2>
                <p className="hint">
                  8 одноразовых кодов для восстановления пароля или входа без
                  аутентификатора. Показываются только при создании; новый набор
                  заменяет прежний.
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
                ) : (
                  <button
                    className="button"
                    disabled={busy || !current}
                    onClick={() =>
                      run(async () => {
                        if (
                          sec.recovery_remaining &&
                          !window.confirm("Заменить прежние резервные коды?")
                        )
                          return;
                        const result = await api(
                          "/auth/recovery-codes",
                          "POST",
                          credentials,
                        );
                        setCodes(result.codes);
                        setCurrent("");
                        setFactor("");
                        await load();
                      })
                    }
                  >
                    Создать резервные коды
                  </button>
                )}
              </section>
            </div>
          </div>
          <section className="account-card">
            <div className="account-card-heading">
              <Monitor size={20} />
              <div>
                <h2>Устройства и сессии</h2>
                <p>
                  Срок сессии — до 12 часов; бездействие завершает доступ
                  раньше.
                </p>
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
                      new CustomEvent("idle-updated", { detail: idle_minutes }),
                    );
                    notify("Время выхода сохранено");
                  })
                }
              >
                {[5, 15, 30, 60, 120, 240].map((v) => (
                  <option key={v} value={v}>
                    {v} минут
                  </option>
                ))}
              </select>
            </label>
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
                      Вход: {new Date(s.created * 1000).toLocaleString("ru-RU")}{" "}
                      · Активность:{" "}
                      {new Date(s.last_seen * 1000).toLocaleTimeString("ru-RU")}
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
        <div className="account-layout">
          <section className="account-card">
            <fieldset disabled={busy} className="account-preferences-controls">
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
                        preference({ ...prefs, start_page: e.target.value }),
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
                  <button type="button" className="button" onClick={changeLang}>
                    {lang === "ru" ? "Русский → English" : "English → Русский"}
                  </button>
                </label>
              </div>
              <label className="account-toggle">
                <div>
                  <strong>Предлагать документы после разбора</strong>
                  <p>Открывать окно с заполненными вариантами автоматически.</p>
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
              <button
                className="text-button"
                onClick={() => run(() => preference(defaults))}
              >
                Вернуть исходное оформление
              </button>
            </fieldset>
          </section>
          <aside className="account-aside">
            <span className="eyebrow">ПРОСТРАНСТВО ДЛЯ ВАС</span>
            <h3>
              Удобство
              <br />
              <em>в каждом дне.</em>
            </h3>
            <p>
              Настройки сохраняются в вашем профиле. На этом устройстве
              оформление применяется сразу.
            </p>
            {install && (
              <button className="button" onClick={install}>
                Установить приложение
                <ArrowUpRight size={16} />
              </button>
            )}
          </aside>
        </div>
      )}
      {tab === "data" && (
        <div className="account-layout">
          <section className="account-card">
            <h2>Данные рабочего места</h2>
            <p className="hint">
              Архив содержит сведения пациентов, вложения, хеш пароля и секрет
              аутентификатора. Храните его в защищённом месте. Восстановление
              выполняется по README при остановленном сервере.
            </p>
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await download("/backup", "priem-backup.zip");
                  notify("Резервная копия подготовлена");
                })
              }
            >
              <Download size={16} />
              Скачать копию
            </button>
            <hr />
            <h2>Демонстрационные данные</h2>
            <p className="hint">
              Можно удалить учебные примеры. Пациенты, добавленные вручную,
              сохранятся.
            </p>
            <button
              className="button danger-outline"
              onClick={() =>
                ask(
                  "Очистить демо-данные?",
                  "Удалятся только пациенты из демо-сценариев, их приёмы и документы.",
                  async () => {
                    await api("/demo/reset", "POST");
                    await refresh();
                    await load();
                    notify("Демо-данные удалены");
                  },
                )
              }
            >
              Сбросить демо
            </button>
          </section>
          <section className="account-card">
            <h2>История действий</h2>
            <p className="hint">
              Последние 100 событий. Пароли, резервные коды и содержимое
              документов в журнал не записываются.
            </p>
            <div className="account-audit">
              {audit.slice(0, 30).map((a) => (
                <div key={a.id}>
                  <span>{actionLabels[a.action] || "Действие с данными"}</span>
                  <time>{new Date(a.date).toLocaleString("ru-RU")}</time>
                </div>
              ))}
            </div>
            <button className="text-button" onClick={() => run(load)}>
              Обновить историю
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
