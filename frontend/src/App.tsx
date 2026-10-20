import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Files,
  FileText,
  Globe,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Pencil,
  Play,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { applyPreferences, IdleGuard } from "./account-utils";
import { api, download } from "./api";
import Landing from "./Landing";
import LegalNotice from "./LegalNotice";
import Login from "./Login";
import Logo from "./Logo";

import { DocumentModal } from "./DocumentModal";
import type { Doc, Encounter, Page, Patient, Visit } from "./domain";
import { date, initials, TEMPLATES, pageForHash, pathForPage } from "./domain";
import { NewVisitModal, PatientModal } from "./PatientForms";
import { Button, Empty, Filter, Modal, PageHeading, SearchBar } from "./ui";
import { VisitTable } from "./VisitTable";
import { VisitWorkspace } from "./VisitWorkspace";
const Account = lazy(() => import("./Account"));
const Library = lazy(() => import("./Library"));

export default function App() {
  const [user, setUser] = useState<any>(null),
    [loading, setLoading] = useState(true),
    [landing, setLanding] = useState(
      location.pathname !== "/app" && location.pathname !== "/app/",
    );
  const [page, setPage] = useState<Page>(() => pageForHash(location.hash)),
    [menu, setMenu] = useState(false),
    [lang, setLang] = useState(localStorage.getItem("priem-language") || "ru");
  const [patients, setPatients] = useState<Patient[]>([]),
    [visits, setVisits] = useState<Visit[]>([]),
    [docs, setDocs] = useState<Doc[]>([]),
    [profile, setProfile] = useState({ doctor_name: "", clinic_name: "" }),
    [scenarios, setScenarios] = useState<any[]>([]);
  const [visit, setVisit] = useState<Encounter | null>(null),
    [modal, setModal] = useState<"patient" | "newVisit" | "demo" | null>(null),
    [patientEdit, setPatientEdit] = useState<Patient | null>(null),
    [docOpen, setDocOpen] = useState<Doc | null>(null);
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(
      null,
    ),
    [busy, setBusy] = useState(""),
    [confirm, setConfirm] = useState<{
      title: string;
      text: string;
      run: () => Promise<void>;
    } | null>(null),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [dirty, setDirty] = useState(false),
    [deferredInstall, setDeferredInstall] = useState<any>(null);
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  function notify(text: string, error = false) {
    setToast({ text, error });
  }
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 5500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    api("/auth/me")
      .then(setUser)
      .catch(() => {})
      .finally(() => setLoading(false));
    const f = () => {
      setUser(null);
      setPatients([]);
      setVisits([]);
      setDocs([]);
      setVisit(null);
      setDocOpen(null);
      setDirty(false);
      notify("Сессия завершена. Войдите снова.", true);
    };
    window.addEventListener("session-expired", f);
    const install = (e: Event) => {
      e.preventDefault();
      setDeferredInstall(e);
    };
    window.addEventListener("beforeinstallprompt", install);
    return () => {
      window.removeEventListener("session-expired", f);
      window.removeEventListener("beforeinstallprompt", install);
    };
  }, []);
  useEffect(() => {
    const navigate = () => {
      setLanding(location.pathname !== "/app" && location.pathname !== "/app/");
      setMenu(false);
      setDocOpen(null);
      setModal(null);
      if (location.pathname.startsWith("/app"))
        setPage(pageForHash(location.hash));
    };
    window.addEventListener("popstate", navigate);
    window.addEventListener("hashchange", navigate);
    return () => {
      window.removeEventListener("popstate", navigate);
      window.removeEventListener("hashchange", navigate);
    };
  }, []);
  useEffect(() => {
    const f = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [dirty]);
  async function refresh() {
    const [p, v, d, pr, s] = await Promise.all([
      api<Patient[]>("/patients"),
      api<Visit[]>("/encounters"),
      api<Doc[]>("/documents"),
      api("/profile"),
      api<any[]>("/scenarios"),
    ]);
    setPatients(p);
    setVisits(v);
    setDocs(d);
    setProfile(pr);
    setScenarios(s);
  }
  useEffect(() => {
    if (user) {
      refresh().catch((e) => notify(e.message, true));
      api("/preferences")
        .then((p) => {
          applyPreferences(p);
          if (!location.hash) setPage(p.start_page);
        })
        .catch(() => {});
    } else {
      document.documentElement.removeAttribute("data-appearance");
    }
  }, [user]);
  async function action(key: string, fn: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy("");
    }
  }
  function go(p: Page) {
    if (
      dirty &&
      !window.confirm("Есть несохранённые изменения. Покинуть приём?")
    )
      return;
    setDirty(false);
    setPage(p);
    history.replaceState(null, "", pathForPage(p));
    setSearch("");
    setFilter("all");
    setMenu(false);
  }
  async function openVisit(id: string) {
    if (
      dirty &&
      !window.confirm("Есть несохранённые изменения. Покинуть приём?")
    )
      return;
    await action("open", async () => {
      const e = await api<Encounter>("/encounters/" + id);
      setDirty(false);
      setVisit(e);
      setPage("visit");
      setMenu(false);
    });
  }
  function enter(destination = "/app") {
    const target = new URL(destination, location.origin);
    setLanding(false);
    if (target.hash) setPage(pageForHash(target.hash));
    history.pushState(
      { surface: "workspace" },
      "",
      target.pathname + target.hash,
    );
  }
  function changeLang() {
    const next = lang === "ru" ? "en" : "ru";
    setLang(next);
    localStorage.setItem("priem-language", next);
  }
  const ask = (title: string, text: string, run: () => Promise<void>) =>
    setConfirm({ title, text, run });
  const filteredPatients = patients.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase()),
  );
  const filteredVisits = visits.filter(
    (v) =>
      (v.patient_name + " " + v.title)
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (filter === "all" || v.status === filter),
  );
  const filteredDocs = docs.filter(
    (d) =>
      (d.patient_name + " " + d.title)
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (filter === "all" || d.status === filter),
  );
  const titles: Record<Page, [string, string]> = {
    dashboard: ["Обзор", "Overview"],
    patients: ["Пациенты", "Patients"],
    encounters: ["Приёмы", "Visits"],
    documents: ["Документы", "Documents"],
    library: ["Бланки", "Blank forms"],
    settings: ["Личный кабинет", "Account"],
    visit: ["Рабочее место", "Workspace"],
  };
  const nav: [Page, any, string, string][] = [
    ["dashboard", LayoutDashboard, "Обзор", "Overview"],
    ["patients", Users, "Пациенты", "Patients"],
    ["encounters", ClipboardList, "Приёмы", "Visits"],
    ["documents", Files, "Документы", "Documents"],
    ["library", BookOpen, "Бланки", "Blank forms"],
  ];
  const toastNode = toast && (
    <div
      className={"toast " + (toast.error ? "error" : "")}
      role={toast.error ? "alert" : "status"}
    >
      {toast.error ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}
      <span>{toast.text}</span>
      <button aria-label="Закрыть уведомление" onClick={() => setToast(null)}>
        <X size={16} />
      </button>
    </div>
  );
  if (loading && !landing)
    return (
      <div className="loading-page">
        <Logo />
        <Loader2 className="spin" />
        <p>Подключаем рабочее место…</p>
      </div>
    );
  if (landing)
    return (
      <>
        <Landing enter={enter} />
        {toastNode}
      </>
    );
  if (!user)
    return (
      <>
        <Login
          onLogin={async () => {
            setUser(await api("/auth/me"));
            await refresh();
          }}
          onBack={() => {
            setLanding(true);
            history.pushState({ surface: "site" }, "", "/");
          }}
          notify={notify}
        />
        {toastNode}
      </>
    );
  return (
    <div className="app-shell">
      <IdleGuard />
      <aside className={"sidebar " + (menu ? "visible" : "")}>
        <a
          href="/"
          className="brand-link"
          onClick={(e) => {
            e.preventDefault();
            if (dirty && !window.confirm("Покинуть несохранённый приём?"))
              return;
            setDirty(false);
            setLanding(true);
            history.pushState({ surface: "site" }, "", "/");
          }}
        >
          <Logo />
        </a>
        <div className="workspace-label">
          {t("РАБОЧЕЕ ПРОСТРАНСТВО", "WORKSPACE")}
        </div>
        <nav>
          {nav.map(([p, Icon, ru, en]) => (
            <button
              key={p}
              className={
                "nav-item " +
                (page === p || (p === "encounters" && page === "visit")
                  ? "active"
                  : "")
              }
              onClick={() => go(p)}
            >
              <Icon size={19} />
              <span>{t(ru, en)}</span>
              {p === "patients" && patients.length > 0 && (
                <span className="nav-count">{patients.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="quiet-demo" onClick={() => setModal("demo")}>
            <Play size={15} />
            {t("Открыть демо", "Explore demo")}
            <ArrowUpRight size={14} />
          </button>
          <button
            className={"nav-item " + (page === "settings" ? "active" : "")}
            onClick={() => go("settings")}
          >
            <Settings size={19} />
            {t("Личный кабинет", "Account")}
          </button>
          <div className="doctor-profile">
            <span className="avatar doctor-avatar">
              {initials(profile.doctor_name || "Врач")}
            </span>
            <div
              role="button"
              tabIndex={0}
              onClick={() => go("settings")}
              onKeyDown={(e) => {
                if (e.key === "Enter") go("settings");
              }}
            >
              <strong>{profile.doctor_name || "Врач"}</strong>
              <span>{t("Локальное рабочее место", "Local workspace")}</span>
            </div>
            <button
              className="icon-button"
              aria-label="Выйти"
              onClick={() => {
                if (dirty && !window.confirm("Выйти без сохранения?")) return;
                action("logout", async () => {
                  await api("/auth/logout", "POST");
                  setUser(null);
                  setVisit(null);
                  setDirty(false);
                });
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      {menu && (
        <button
          className="menu-scrim"
          aria-label="Закрыть меню"
          onClick={() => setMenu(false)}
        />
      )}
      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button mobile-menu"
              aria-label="Меню"
              onClick={() => setMenu(!menu)}
            >
              <Menu size={22} />
            </button>
            <span className="breadcrumb">
              {t("Рабочее пространство", "Workspace")}
              <ChevronRight size={14} />
              <strong>{t(...titles[page])}</strong>
            </span>
          </div>
          <div className="topbar-right">
            <span className="connection">
              <i />
              {t("Локальный режим", "Local mode")}
            </span>
            <button
              className="language-button"
              onClick={changeLang}
              aria-label="Сменить язык"
            >
              <Globe size={15} />
              {lang.toUpperCase()}
            </button>
            <button
              className="avatar small"
              aria-label="Открыть личный кабинет"
              onClick={() => go("settings")}
            >
              {initials(profile.doctor_name || "Врач")}
            </button>
          </div>
        </header>
        <div className="page-content">
          <Suspense fallback={<p role="status">Загружаем раздел…</p>}>
            {page === "dashboard" && (
              <>
                <div className="page-heading">
                  <div>
                    <div className="eyebrow">
                      <CalendarDays size={14} />
                      {new Date().toLocaleDateString(
                        lang === "ru" ? "ru-RU" : "en-GB",
                        { weekday: "long", day: "numeric", month: "long" },
                      )}
                    </div>
                    <h1>{t("Ваше рабочее пространство", "Your workspace")}</h1>
                    <p>
                      {t(
                        "Всё, что нужно для внимательного приёма.",
                        "Everything you need for a thoughtful consultation.",
                      )}
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    onClick={() => setModal("newVisit")}
                  >
                    <Plus size={18} />
                    {t("Новый приём", "New visit")}
                  </Button>
                </div>
                <section className="dashboard-hero premium-hero">
                  <div className="hero-copy">
                    <span className="hero-kicker">
                      {t("ПРОСТРАНСТВО ДЛЯ ВРАЧА", "SPACE FOR YOUR PRACTICE")}
                    </span>
                    <h2>
                      {t("Внимание — пациенту.", "Attention to your patient.")}
                      <br />
                      <em>
                        {t(
                          "Остальное — под рукой.",
                          "Everything else, at hand.",
                        )}
                      </em>
                    </h2>
                    <p>
                      {t(
                        "Приёмы, карточки и нужные бланки. Просто, спокойно, в одном месте.",
                        "Visits, records and the forms you need. Together in one calm space.",
                      )}
                    </p>
                    <div className="button-row">
                      <Button variant="dark" onClick={() => go("library")}>
                        <BookOpen size={17} />
                        {t("Найти бланк", "Find a form")}
                        <ArrowRight size={17} />
                      </Button>
                      <button
                        className="hero-demo-link"
                        onClick={() => setModal("demo")}
                      >
                        <Play size={14} />
                        {t("Попробовать демо-приём", "Try a demo visit")}
                      </button>
                    </div>
                  </div>
                  <div className="premium-sculpture" aria-hidden="true">
                    <div className="sculpture-disc disc-back" />
                    <div className="sculpture-disc disc-front" />
                    <span>
                      Меньше рутины.
                      <br />
                      Больше заботы.
                    </span>
                  </div>
                </section>
                <div className="stats-grid">
                  {[
                    [
                      Users,
                      t("Пациенты", "Patients"),
                      patients.length,
                      t("В вашей картотеке", "In your directory"),
                    ],
                    [
                      ClipboardList,
                      t("Приёмы", "Visits"),
                      visits.length,
                      t("Сохранено в системе", "Saved in the system"),
                    ],
                    [
                      FileText,
                      t("Документы", "Documents"),
                      docs.length,
                      t("Черновики и проверенные", "Drafts and reviewed"),
                    ],
                  ].map(([Icon, label, value, caption], i) => {
                    const I = Icon as any;
                    return (
                      <button
                        className="stat-card"
                        key={i}
                        onClick={() =>
                          go(
                            (["patients", "encounters", "documents"] as Page[])[
                              i
                            ],
                          )
                        }
                      >
                        <div className="stat-top">
                          <span>{label as string}</span>
                          <I size={19} />
                        </div>
                        <strong>{value as number}</strong>
                        <div className="stat-caption">
                          {caption as string}
                          <ArrowUpRight size={16} />
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="dashboard-grid">
                  <section className="panel recent-panel">
                    <div className="panel-heading">
                      <h2>{t("Последние приёмы", "Recent visits")}</h2>
                      <button
                        className="text-button"
                        onClick={() => go("encounters")}
                      >
                        {t("Все приёмы", "All visits")}
                        <ArrowRight size={15} />
                      </button>
                    </div>
                    {visits.length ? (
                      <VisitTable
                        rows={visits.slice(0, 4)}
                        open={openVisit}
                        lang={lang}
                      />
                    ) : (
                      <Empty
                        icon={ClipboardList}
                        title={t(
                          "Начните с первого приёма",
                          "Start your first visit",
                        )}
                        text={t(
                          "Создайте пациента или откройте готовый демонстрационный сценарий.",
                          "Add a patient or explore a prepared demonstration.",
                        )}
                      >
                        <Button onClick={() => setModal("demo")}>
                          <FileText size={16} />
                          {t("Выбрать сценарий", "Choose a scenario")}
                        </Button>
                      </Empty>
                    )}
                  </section>
                  <section className="panel workflow">
                    <div className="panel-heading">
                      <h2>
                        {t(
                          "От разговора к документу",
                          "From conversation to document",
                        )}
                      </h2>
                    </div>
                    {[
                      [
                        BookOpen,
                        t("Соберите сведения", "Collect details"),
                        t(
                          "Готовый диалог или ручной ввод",
                          "Prepared dialogue or manual input",
                        ),
                      ],
                      [
                        ClipboardCheck,
                        t("Проверьте карточку", "Review the record"),
                        t(
                          "Источники, правки и подтверждения",
                          "Sources, edits and confirmations",
                        ),
                      ],
                      [
                        FileText,
                        t("Подготовьте документ", "Prepare a document"),
                        t("DOCX, PDF и печать", "DOCX, PDF and print"),
                      ],
                    ].map(([Icon, title, sub], i) => {
                      const I = Icon as any;
                      return (
                        <div className="workflow-row" key={i}>
                          <span className="step-icon">
                            <I size={18} />
                          </span>
                          <div>
                            <strong>{title as string}</strong>
                            <p>{sub as string}</p>
                          </div>
                          <span className="step-number">0{i + 1}</span>
                        </div>
                      );
                    })}
                    <div className="workflow-foot">
                      <ShieldCheck size={15} />
                      {t(
                        "Решение всегда остаётся за врачом",
                        "The doctor always makes the final decision",
                      )}
                    </div>
                  </section>
                </div>
                <div className="page-foot">
                  <Activity size={15} />
                  {t(
                    "Приём — от разговора к проверенному документу",
                    "Priem — from conversation to a reviewed document",
                  )}
                  <span>
                    v1.0 · {t("Учебная версия", "Educational edition")}
                  </span>
                </div>
              </>
            )}
            {page === "patients" && (
              <>
                <PageHeading
                  title={t("Пациенты", "Patients")}
                  subtitle={t(
                    "Карточки пациентов и история ваших приёмов.",
                    "Patient records and consultation history.",
                  )}
                >
                  <Button
                    variant="primary"
                    onClick={() => {
                      setPatientEdit(null);
                      setModal("patient");
                    }}
                  >
                    <Plus size={18} />
                    {t("Добавить пациента", "Add patient")}
                  </Button>
                </PageHeading>
                <SearchBar
                  value={search}
                  set={setSearch}
                  placeholder={t(
                    "Найти пациента по имени…",
                    "Search patients by name…",
                  )}
                />
                <section className="panel">
                  {filteredPatients.length ? (
                    <div className="table-scroll">
                      <table className="patient-table">
                        <thead>
                          <tr>
                            <th>{t("Пациент", "Patient")}</th>
                            <th>{t("Дата рождения", "Date of birth")}</th>
                            <th>{t("Приёмы", "Visits")}</th>
                            <th>{t("Примечание", "Note")}</th>
                            <th>
                              <span className="sr-only">Действия</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredPatients.map((p) => (
                            <tr key={p.id}>
                              <td>
                                <div className="person-cell">
                                  <span className="avatar">
                                    {initials(p.name)}
                                  </span>
                                  <div>
                                    <strong>{p.name}</strong>
                                    {!!p.demo && (
                                      <span className="subtle">
                                        {t(
                                          "Демонстрационный пациент",
                                          "Demonstration patient",
                                        )}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td
                                data-label={t("Дата рождения", "Date of birth")}
                              >
                                {p.birth_date ? date(p.birth_date) : "—"}
                              </td>
                              <td data-label={t("Приёмы", "Visits")}>
                                {p.encounters_count}
                              </td>
                              <td
                                className="note-cell"
                                data-label={t("Примечание", "Note")}
                              >
                                {p.note || "—"}
                              </td>
                              <td>
                                <div className="row-actions">
                                  <button
                                    className="icon-button"
                                    aria-label={"Редактировать " + p.name}
                                    onClick={() => {
                                      setPatientEdit(p);
                                      setModal("patient");
                                    }}
                                  >
                                    <Pencil size={16} />
                                  </button>
                                  <button
                                    className="icon-button"
                                    aria-label={"Удалить " + p.name}
                                    onClick={() =>
                                      ask(
                                        "Удалить пациента?",
                                        "Будут удалены его приёмы, вложения и документы. Это действие нельзя отменить.",
                                        async () => {
                                          await api(
                                            "/patients/" + p.id,
                                            "DELETE",
                                          );
                                          await refresh();
                                          notify("Пациент удалён");
                                        },
                                      )
                                    }
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                  <Button
                                    onClick={() =>
                                      action("new", async () => {
                                        const e = await api<Encounter>(
                                          "/encounters",
                                          "POST",
                                          { patient_id: p.id },
                                        );
                                        setVisit(e);
                                        setPage("visit");
                                        await refresh();
                                      })
                                    }
                                  >
                                    <Plus size={15} />
                                    {t("Приём", "Visit")}
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty
                      icon={Users}
                      title={
                        search
                          ? t("Ничего не найдено", "No matches")
                          : t("В картотеке пока пусто", "No patients yet")
                      }
                      text={
                        search
                          ? t("Попробуйте другое имя.", "Try another name.")
                          : t(
                              "Добавьте первого пациента или начните с демо.",
                              "Add your first patient or try the demo.",
                            )
                      }
                    >
                      <Button
                        onClick={() => {
                          setPatientEdit(null);
                          setModal("patient");
                        }}
                      >
                        <Plus size={16} />
                        {t("Добавить пациента", "Add patient")}
                      </Button>
                    </Empty>
                  )}
                </section>
              </>
            )}
            {page === "encounters" && (
              <>
                <PageHeading
                  title={t("Приёмы", "Visits")}
                  subtitle={t(
                    "История разговоров, сведений и документов.",
                    "Your consultation history and documents.",
                  )}
                >
                  <Button
                    variant="primary"
                    onClick={() => setModal("newVisit")}
                  >
                    <Plus size={18} />
                    {t("Новый приём", "New visit")}
                  </Button>
                </PageHeading>
                <div className="list-tools">
                  <SearchBar
                    value={search}
                    set={setSearch}
                    placeholder={t(
                      "Поиск по пациенту или приёму…",
                      "Search patient or visit…",
                    )}
                  />
                  <Filter
                    value={filter}
                    set={setFilter}
                    options={[
                      ["all", t("Все", "All")],
                      ["draft", t("В работе", "In progress")],
                      ["completed", t("Завершённые", "Completed")],
                    ]}
                  />
                </div>
                <section className="panel">
                  {filteredVisits.length ? (
                    <VisitTable
                      rows={filteredVisits}
                      open={openVisit}
                      lang={lang}
                    />
                  ) : (
                    <Empty
                      icon={ClipboardList}
                      title={t("Приёмов пока нет", "No visits found")}
                      text={t(
                        "Создайте новый приём или откройте демонстрационный.",
                        "Create a visit or open a demonstration.",
                      )}
                    >
                      <Button onClick={() => setModal("demo")}>
                        <FileText size={16} />
                        {t("Демо-сценарии", "Demo scenarios")}
                      </Button>
                    </Empty>
                  )}
                </section>
              </>
            )}
            {page === "library" && <Library lang={lang} notify={notify} />}
            {page === "documents" && (
              <>
                <PageHeading
                  title={t("Документы", "Documents")}
                  subtitle={t(
                    "Черновики и проверенные версии документов ваших приёмов.",
                    "Drafts and reviewed versions of your consultation documents.",
                  )}
                />
                <div className="list-tools">
                  <SearchBar
                    value={search}
                    set={setSearch}
                    placeholder={t(
                      "Найти документ или пациента…",
                      "Search document or patient…",
                    )}
                  />
                  <Filter
                    value={filter}
                    set={setFilter}
                    options={[
                      ["all", t("Все", "All")],
                      ["draft", t("Черновики", "Drafts")],
                      ["reviewed", t("Проверенные", "Reviewed")],
                    ]}
                  />
                </div>
                <section className="panel">
                  {filteredDocs.length ? (
                    <div className="document-list">
                      {filteredDocs.map((d) => (
                        <button
                          className="document-row"
                          key={d.id}
                          onClick={() =>
                            action("doc", async () =>
                              setDocOpen(await api("/documents/" + d.id)),
                            )
                          }
                        >
                          <span className="document-icon">
                            <FileText size={21} />
                          </span>
                          <div>
                            <strong>{t(...TEMPLATES[d.type])}</strong>
                            <span>
                              {d.patient_name} · {date(d.created)} · v
                              {d.version}
                            </span>
                          </div>
                          <span
                            className={
                              "badge " +
                              (d.status === "reviewed" ? "green" : "")
                            }
                          >
                            {d.status === "reviewed"
                              ? t("Проверен", "Reviewed")
                              : t("Черновик", "Draft")}
                          </span>
                          <ChevronRight size={18} />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <Empty
                      icon={FileText}
                      title={t(
                        "Здесь появятся документы",
                        "Documents will appear here",
                      )}
                      text={t(
                        "Откройте приём, проверьте карточку и выберите шаблон.",
                        "Open a visit, review the record and choose a template.",
                      )}
                    >
                      <Button onClick={() => go("encounters")}>
                        {t("К приёмам", "View visits")}
                        <ArrowRight size={16} />
                      </Button>
                    </Empty>
                  )}
                </section>
              </>
            )}
            {page === "visit" && visit && (
              <VisitWorkspace
                key={visit.id}
                encounter={visit}
                setEncounter={setVisit}
                refresh={refresh}
                action={action}
                busy={busy}
                notify={notify}
                setDirty={setDirty}
                openDoc={async (id) =>
                  setDocOpen(await api("/documents/" + id))
                }
                lang={lang}
                back={() => go("encounters")}
                ask={ask}
              />
            )}
            {page === "settings" && (
              <Account
                profile={profile}
                update={setProfile}
                lang={lang}
                changeLang={changeLang}
                action={action}
                notify={notify}
                refresh={refresh}
                ask={ask}
                logout={() => {
                  setUser(null);
                  setVisit(null);
                  setPatients([]);
                  setVisits([]);
                  setDocs([]);
                  setDocOpen(null);
                  setDirty(false);
                }}
                install={
                  deferredInstall
                    ? async () => {
                        await deferredInstall.prompt();
                        const result = await deferredInstall.userChoice;
                        if (result.outcome === "accepted") {
                          setDeferredInstall(null);
                          notify("Приложение установлено");
                        }
                      }
                    : null
                }
              />
            )}
          </Suspense>
        </div>
        <LegalNotice />
      </main>
      {modal === "patient" && (
        <PatientModal
          patient={patientEdit}
          close={() => setModal(null)}
          save={async (body) => {
            await action("patient", async () => {
              await api(
                patientEdit ? "/patients/" + patientEdit.id : "/patients",
                patientEdit ? "PUT" : "POST",
                body,
              );
              await refresh();
              setModal(null);
              notify(patientEdit ? "Карточка обновлена" : "Пациент добавлен");
            });
          }}
          busy={busy !== ""}
        />
      )}
      {modal === "newVisit" && (
        <NewVisitModal
          patients={patients}
          close={() => setModal(null)}
          addPatient={() => {
            setPatientEdit(null);
            setModal("patient");
          }}
          demo={() => setModal("demo")}
          busy={busy !== ""}
          create={async (patient_id, title) =>
            action("newVisit", async () => {
              const e = await api<Encounter>("/encounters", "POST", {
                patient_id,
                title,
              });
              setVisit(e);
              setDirty(false);
              setPage("visit");
              setModal(null);
              await refresh();
            })
          }
        />
      )}
      {modal === "demo" && (
        <Modal
          title={t("Выберите демо-приём", "Choose a demo visit")}
          onClose={() => setModal(null)}
        >
          <p className="modal-intro">
            {t(
              "Вымышленные пациенты, подготовленные диалоги и воспроизводимый разбор. Микрофон не требуется.",
              "Fictional patients, prepared conversations and reproducible results. No microphone required.",
            )}
          </p>
          <div className="scenario-list">
            {scenarios.map((s, i) => (
              <button
                key={s.id}
                disabled={!!busy}
                onClick={() => {
                  if (
                    dirty &&
                    !window.confirm(
                      "Открыть демо без сохранения текущих изменений?",
                    )
                  )
                    return;
                  action("demo", async () => {
                    const e = await api<Encounter>(
                      "/scenarios/" + s.id + "/start",
                      "POST",
                    );
                    setVisit(e);
                    setDirty(false);
                    setPage("visit");
                    setModal(null);
                    await refresh();
                    notify("Демонстрационный приём создан");
                  });
                }}
              >
                <span className="scenario-number">0{i + 1}</span>
                <div>
                  <strong>{s.title}</strong>
                  <span>{s.subtitle}</span>
                </div>
                <span className="badge">{s.language.toUpperCase()}</span>
                <ArrowUpRight size={20} />
              </button>
            ))}
          </div>
          <div className="notice">
            <ShieldCheck size={17} />
            {t(
              "Демо-результаты обозначены явно. Произвольный текст не выдаётся за результат работы нейросети.",
              "Demo results are clearly labelled. Arbitrary text is not presented as AI analysis.",
            )}
          </div>
        </Modal>
      )}
      {docOpen && (
        <DocumentModal
          doc={docOpen}
          edit={async (body) => {
            await api("/documents/" + docOpen.id + "/contents", "PUT", body);
            setDocOpen(await api("/documents/" + docOpen.id));
            await refresh();
            if (visit) setVisit(await api("/encounters/" + visit.id));
            notify("Документ сохранён");
          }}
          close={() => setDocOpen(null)}
          lang={lang}
          busy={!!busy}
          review={() =>
            action("review", async () => {
              await api("/documents/" + docOpen.id + "/review", "POST");
              setDocOpen(await api("/documents/" + docOpen.id));
              await refresh();
              if (visit) setVisit(await api("/encounters/" + visit.id));
              notify("Документ проверен. Экспорт доступен.");
            })
          }
          exportDoc={(format) =>
            action("export", async () => {
              await download(
                "/documents/" + docOpen.id + "/export/" + format,
                `priem-${docOpen.id.slice(0, 8)}.${format}`,
              );
              notify("Файл подготовлен");
            })
          }
          remove={() =>
            ask(
              "Удалить документ?",
              "Будет удалена только выбранная версия.",
              async () => {
                await api("/documents/" + docOpen.id, "DELETE");
                setDocOpen(null);
                await refresh();
                if (visit) setVisit(await api("/encounters/" + visit.id));
              },
            )
          }
        />
      )}
      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <p className="modal-intro">{confirm.text}</p>
          <div className="modal-actions">
            <Button onClick={() => setConfirm(null)}>Отмена</Button>
            <Button
              variant="danger"
              disabled={!!busy}
              onClick={() =>
                action("confirm", async () => {
                  await confirm.run();
                  setConfirm(null);
                })
              }
            >
              {busy ? (
                <Loader2 className="spin" size={16} />
              ) : (
                <Trash2 size={16} />
              )}
              Подтвердить
            </Button>
          </div>
        </Modal>
      )}
      {toastNode}
    </div>
  );
}
