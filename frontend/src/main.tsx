import React, { useState, useEffect, useRef, type ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import {
  Activity,
  ArrowUpRight,
  ArrowRight,
  Plus,
  Search,
  LayoutDashboard,
  Users,
  ClipboardList,
  Files,
  Settings,
  LogOut,
  ChevronRight,
  X,
  Check,
  CheckCheck,
  FileText,
  Download,
  Printer,
  Globe,
  Paperclip,
  Trash2,
  Pencil,
  Clock3,
  ShieldCheck,
  AlertCircle,
  Menu,
  PanelLeftClose,
  Loader2,
  Play,
  RotateCcw,
  BookOpen,
  CheckCircle2,
  MoreHorizontal,
  CalendarDays,
} from "lucide-react";
import { api, download } from "./api";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/500-italic.css";
import Library from "./Library";
import Landing from "./Landing";
import LegalNotice from "./LegalNotice";
import Logo from "./Logo";
import Account from "./Account";
import { ClipboardCheck } from "lucide-react";
import Login from "./Login";
import DocumentSuggestions, {
  ContentFields,
  contentsFromSnapshot,
} from "./DocumentSuggestions";
import { applyPreferences, IdleGuard } from "./account-utils";
import "./style.css";
import "./account.css";
import "./landing-cinematic.css";
import "./responsive.css";

type Page =
  | "dashboard"
  | "patients"
  | "encounters"
  | "documents"
  | "library"
  | "settings"
  | "visit";
type Patient = {
  id: string;
  name: string;
  birth_date: string;
  note: string;
  demo: number;
  encounters_count: number;
};
type Visit = {
  id: string;
  patient_id: string;
  patient_name: string;
  title: string;
  date: string;
  status: string;
  scenario_id: string | null;
  demo: number;
  documents_count: number;
};
type CardField = { value: string; status: string; source: number | null };
type Segment = { speaker: string; text: string; time: string };
type Doc = {
  id: string;
  encounter_id: string;
  title: string;
  type: string;
  version: number;
  status: string;
  created: string;
  patient_name?: string;
  snapshot?: any;
};
type Encounter = {
  id: string;
  patient_id: string;
  patient: Patient;
  title: string;
  date: string;
  status: string;
  scenario_id: string | null;
  transcript: Segment[];
  input_version: number;
  card: Record<string, CardField>;
  notes: string;
  analysis: any;
  analysis_stale: boolean;
  attachments: any[];
  documents: Doc[];
};
const FIELD_LABELS: Record<string, [string, string]> = {
  complaints: ["Жалобы", "Complaints"],
  duration: ["Длительность симптомов", "Symptom duration"],
  history: ["Анамнез", "Medical history"],
  allergies: ["Аллергии", "Allergies"],
  medications: ["Лекарства", "Medication"],
  research: ["Результаты исследований", "Test results"],
};
const TEMPLATES: Record<string, [string, string]> = {
  protocol: ["Протокол приёма", "Consultation record"],
  referral: ["Направление на исследование", "Test referral"],
  attendance: ["Справка о посещении", "Attendance confirmation"],
};
const STATUS: Record<string, string> = {
  missing: "Не указано",
  mock: "Демо-данные",
  manual: "Введено вручную",
  confirmed: "Подтверждено",
  conflict: "Противоречие",
};
const date = (s: string) =>
  new Date(s).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const initials = (s: string) =>
  s
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
function Button({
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
function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const d = ref.current;
    const f = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d?.addEventListener("cancel", f);
    return () => d?.removeEventListener("cancel", f);
  }, []);
  return (
    <dialog ref={ref} className={"modal " + (wide ? "wide" : "")}>
      <header>
        <h2>{title}</h2>
        <button className="icon-button" aria-label="Закрыть" onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
function Empty({
  icon: Icon = Files,
  title,
  text,
  children,
}: {
  icon?: any;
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
function pageForHash(hash: string): Page {
  if (hash === "#account") return "settings";
  const name = hash.slice(1);
  return ["patients", "encounters", "documents", "library"].includes(name)
    ? (name as Page)
    : "dashboard";
}
function App() {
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
    return () => window.removeEventListener("popstate", navigate);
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
    history.replaceState(
      null,
      "",
      p === "library"
        ? "/app#library"
        : p === "settings"
          ? "/app#account"
          : "/app",
    );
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
                <Button variant="primary" onClick={() => setModal("newVisit")}>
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
                      {t("Остальное — под рукой.", "Everything else, at hand.")}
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
                <span>v1.0 · {t("Учебная версия", "Educational edition")}</span>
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
                <Button variant="primary" onClick={() => setModal("newVisit")}>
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
                            {d.patient_name} · {date(d.created)} · v{d.version}
                          </span>
                        </div>
                        <span
                          className={
                            "badge " + (d.status === "reviewed" ? "green" : "")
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
              openDoc={async (id) => setDocOpen(await api("/documents/" + id))}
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
function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {children}
    </div>
  );
}
function SearchBar({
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
        <button onClick={() => set("")} aria-label="Очистить поиск">
          <X size={15} />
        </button>
      )}
    </label>
  );
}
function Filter({
  value,
  set,
  options,
}: {
  value: string;
  set: (s: string) => void;
  options: string[][];
}) {
  return (
    <div className="filter-tabs">
      {options.map(([v, label]) => (
        <button
          key={v}
          className={value === v ? "selected" : ""}
          onClick={() => set(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
function VisitTable({
  rows,
  open,
  lang,
}: {
  rows: Visit[];
  open: (id: string) => void;
  lang: string;
}) {
  return (
    <div className="table-scroll">
      <table className="visit-table">
        <thead>
          <tr>
            <th>{lang === "ru" ? "Пациент" : "Patient"}</th>
            <th>{lang === "ru" ? "Дата приёма" : "Visit date"}</th>
            <th>{lang === "ru" ? "Статус" : "Status"}</th>
            <th>{lang === "ru" ? "Документы" : "Documents"}</th>
            <th>
              <span className="sr-only">Открыть</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((v) => (
            <tr key={v.id}>
              <td>
                <button
                  className="person-cell person-button"
                  onClick={() => open(v.id)}
                >
                  <span className="avatar">{initials(v.patient_name)}</span>
                  <span>
                    <strong>{v.patient_name}</strong>
                    <span className="subtle">
                      {v.title}
                      {v.scenario_id ? " · DEMO" : ""}
                    </span>
                  </span>
                </button>
              </td>
              <td
                className="nowrap"
                data-label={lang === "ru" ? "Дата приёма" : "Visit date"}
              >
                {date(v.date)}
              </td>
              <td data-label={lang === "ru" ? "Статус" : "Status"}>
                <span
                  className={
                    "badge " + (v.status === "completed" ? "green" : "amber")
                  }
                >
                  <i />
                  {v.status === "completed"
                    ? lang === "ru"
                      ? "Завершён"
                      : "Completed"
                    : lang === "ru"
                      ? "В работе"
                      : "In progress"}
                </span>
              </td>
              <td data-label={lang === "ru" ? "Документы" : "Documents"}>
                <span className="table-doc-count">
                  <FileText size={15} />
                  {v.documents_count}
                </span>
              </td>
              <td>
                <button
                  className="icon-button"
                  aria-label={"Открыть приём " + v.patient_name}
                  onClick={() => open(v.id)}
                >
                  <ArrowUpRight size={18} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function PatientModal({
  patient,
  close,
  save,
  busy,
}: {
  patient: Patient | null;
  close: () => void;
  save: (b: any) => Promise<void>;
  busy: boolean;
}) {
  const [name, setName] = useState(patient?.name || ""),
    [birth, setBirth] = useState(patient?.birth_date || ""),
    [note, setNote] = useState(patient?.note || "");
  return (
    <Modal
      title={patient ? "Редактировать пациента" : "Новый пациент"}
      onClose={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save({ name, birth_date: birth, note });
        }}
      >
        <label className="field">
          Имя пациента
          <input
            required
            maxLength={150}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Фамилия и имя"
          />
        </label>
        <label className="field">
          Дата рождения
          <input
            type="date"
            value={birth}
            onChange={(e) => setBirth(e.target.value)}
            max={new Date().toISOString().slice(0, 10)}
          />
        </label>
        <label className="field">
          Примечание
          <textarea
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Необязательные сведения"
          />
        </label>
        <div className="notice">
          <ShieldCheck size={16} />
          Для учебной демонстрации используйте вымышленные данные.
        </div>
        <div className="modal-actions">
          <Button onClick={close}>Отмена</Button>
          <Button
            variant="primary"
            type="submit"
            disabled={busy || !name.trim()}
          >
            Сохранить пациента
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function NewVisitModal({
  patients,
  close,
  addPatient,
  demo,
  create,
  busy,
}: {
  patients: Patient[];
  close: () => void;
  addPatient: () => void;
  demo: () => void;
  create: (p: string, t: string) => void;
  busy: boolean;
}) {
  const [pid, setPid] = useState(patients[0]?.id || ""),
    [title, setTitle] = useState("Очный приём");
  return (
    <Modal title="Новый приём" onClose={close}>
      {patients.length ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            create(pid, title);
          }}
        >
          <label className="field">
            Пациент
            <select value={pid} onChange={(e) => setPid(e.target.value)}>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Название приёма
            <input
              maxLength={200}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <button type="button" className="text-button" onClick={addPatient}>
            <Plus size={16} />
            Добавить нового пациента
          </button>
          <div className="notice">
            <BookOpen size={17} />
            Микрофон отложен. Добавляйте текст разговора вручную или используйте
            готовый сценарий.
          </div>
          <div className="modal-actions">
            <Button onClick={demo}>
              <FileText size={16} />
              Демо-приём
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              Создать приём
            </Button>
          </div>
        </form>
      ) : (
        <Empty
          icon={Users}
          title="Сначала добавьте пациента"
          text="Или начните с готового демонстрационного приёма."
        >
          <div className="button-row">
            <Button onClick={demo}>Открыть демо</Button>
            <Button variant="primary" onClick={addPatient}>
              <Plus size={16} />
              Добавить пациента
            </Button>
          </div>
        </Empty>
      )}
    </Modal>
  );
}
function VisitWorkspace({
  encounter: e,
  setEncounter,
  refresh,
  action,
  busy,
  notify,
  setDirty,
  openDoc,
  lang,
  back,
  ask,
}: {
  encounter: Encounter;
  setEncounter: (e: Encounter) => void;
  refresh: () => Promise<void>;
  action: (k: string, f: () => Promise<void>) => Promise<void>;
  busy: string;
  notify: (s: string, err?: boolean) => void;
  setDirty: (b: boolean) => void;
  openDoc: (id: string) => Promise<void>;
  lang: string;
  back: () => void;
  ask: (t: string, s: string, f: () => Promise<void>) => void;
}) {
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const [tab, setTab] = useState("record"),
    [segments, setSegments] = useState<Segment[]>(e.transcript),
    [card, setCard] = useState(e.card),
    [notes, setNotes] = useState(e.notes),
    [textDirty, setTextDirty] = useState(false),
    [cardDirty, setCardDirty] = useState(false),
    [job, setJob] = useState(""),
    [stage, setStage] = useState(""),
    [translation, setTranslation] = useState(false),
    [docType, setDocType] = useState(""),
    [study, setStudy] = useState(""),
    [reason, setReason] = useState(""),
    [docNotes, setDocNotes] = useState(""),
    [docLang, setDocLang] = useState("ru"),
    [focusSource, setFocusSource] = useState<number | null>(null),
    [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setSegments(e.transcript);
    setTextDirty(false);
  }, [JSON.stringify(e.transcript)]);
  useEffect(() => {
    setCard(e.card);
    setNotes(e.notes);
    setCardDirty(false);
  }, [JSON.stringify(e.card), e.notes]);
  useEffect(() => {
    setDirty(textDirty || cardDirty);
  }, [textDirty, cardDirty]);
  useEffect(() => {
    if (!job) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const j = await api("/jobs/" + job);
        if (!active) return;
        setStage(j.status);
        if (j.status === "completed") {
          setJob("");
          setEncounter(await api("/encounters/" + e.id));
          notify("Демонстрационный разбор готов. Проверьте поля карточки.");
          await refresh();
          const preferences = await api("/preferences");
          if (preferences.auto_suggestions) setSuggestionsOpen(true);
        } else if (j.status === "failed") {
          setJob("");
          notify(j.error || "Обработка прервана", true);
        } else timer = setTimeout(poll, 600);
      } catch (err) {
        if (active) {
          setJob("");
          notify((err as Error).message, true);
        }
      }
    };
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [job]);
  async function saveText() {
    const next = await api<Encounter>(
      "/encounters/" + e.id + "/transcript",
      "PUT",
      { segments, expected_version: e.input_version },
    );
    setEncounter(next);
    setTextDirty(false);
    return next;
  }
  async function saveCard() {
    const next = await api<Encounter>("/encounters/" + e.id + "/card", "PUT", {
      card,
      notes,
    });
    setEncounter(next);
    setCardDirty(false);
    return next;
  }
  function setField(key: string, value: string) {
    setCard({
      ...card,
      [key]: {
        ...card[key],
        value,
        status: value.trim() ? "manual" : "missing",
      },
    });
    setCardDirty(true);
  }
  function confirmField(key: string) {
    setCard({
      ...card,
      [key]: {
        ...card[key],
        status: card[key].status === "confirmed" ? "manual" : "confirmed",
      },
    });
    setCardDirty(true);
  }
  const confirmed = Object.values(card).filter(
    (f) => f.value.trim() && f.status === "confirmed",
  ).length;
  const filled = Object.values(card).filter((f) => f.value.trim()).length;
  return (
    <>
      {suggestionsOpen && (
        <DocumentSuggestions
          encounterId={e.id}
          close={() => setSuggestionsOpen(false)}
          notify={notify}
          openDoc={openDoc}
          onDone={async () => {
            setEncounter(await api("/encounters/" + e.id));
            await refresh();
          }}
        />
      )}
      <div className="visit-top">
        <button className="text-button muted" onClick={back}>
          ← {t("Все приёмы", "All visits")}
        </button>
        <span className="badge">
          {e.scenario_id ? "DEMO" : t("Ручной ввод", "Manual input")}
        </span>
        <span
          className={"badge " + (e.status === "completed" ? "green" : "amber")}
        >
          {e.status === "completed"
            ? t("Завершён", "Completed")
            : t("В работе", "In progress")}
        </span>
      </div>
      <div className="page-heading">
        <div className="visit-person">
          <span className="avatar large">{initials(e.patient.name)}</span>
          <div>
            <h1>{e.patient.name}</h1>
            <p>
              {e.title} · {date(e.date)}
              {e.patient.birth_date
                ? " · " +
                  t("Дата рождения: ", "Born: ") +
                  date(e.patient.birth_date)
                : ""}
            </p>
          </div>
        </div>
        <div className="button-row">
          <Button
            disabled={!!busy || !!job}
            onClick={() =>
              action("proposals", async () => {
                if (textDirty) await saveText();
                if (cardDirty) await saveCard();
                setSuggestionsOpen(true);
              })
            }
          >
            <FileText size={16} />
            {t("Подготовить документы", "Prepare documents")}
          </Button>
          <Button
            disabled={!!busy || !!job}
            onClick={() =>
              action("status", async () => {
                if (textDirty) await saveText();
                if (cardDirty) await saveCard();
                setEncounter(
                  await api("/encounters/" + e.id + "/status", "PUT", {
                    status: e.status === "completed" ? "draft" : "completed",
                  }),
                );
                await refresh();
                notify(
                  e.status === "completed"
                    ? "Приём возвращён в работу"
                    : "Приём завершён",
                );
              })
            }
          >
            {e.status === "completed" ? (
              <RotateCcw size={16} />
            ) : (
              <CheckCheck size={17} />
            )}{" "}
            {e.status === "completed"
              ? t("Вернуть в работу", "Reopen")
              : t("Завершить приём", "Complete visit")}
          </Button>
          <button
            className="icon-button"
            aria-label="Удалить приём"
            onClick={() =>
              ask(
                "Удалить приём?",
                "Будут удалены текст, карточка, вложения и документы этого приёма.",
                async () => {
                  await api("/encounters/" + e.id, "DELETE");
                  setDirty(false);
                  await refresh();
                  back();
                },
              )
            }
          >
            <Trash2 size={18} />
          </button>
        </div>
      </div>
      <div
        className="workspace-tabs"
        role="tablist"
        aria-label="Разделы приёма"
      >
        {[
          [
            "record",
            t("Разговор и карточка", "Conversation & record"),
            BookOpen,
          ],
          ["attachments", t("Вложения", "Attachments"), Paperclip],
          ["documents", t("Документы", "Documents"), FileText],
        ].map(([key, title, Icon]) => {
          const I = Icon as any;
          return (
            <button
              key={key as string}
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? "active" : ""}
              onClick={() => setTab(key as string)}
            >
              <I size={17} />
              {title as string}
              {key === "attachments" && <span>{e.attachments.length}</span>}
              {key === "documents" && <span>{e.documents.length}</span>}
            </button>
          );
        })}
      </div>
      {tab === "record" && (
        <>
          <div className="workspace-notice">
            <FileText size={17} />
            <span>
              {t(
                "Учебный приём · сведения и документы проверяет врач.",
                "Educational consultation · records and documents are reviewed by the doctor.",
              )}
            </span>
            {e.analysis_stale && (
              <span className="badge amber">
                {t("Разбор устарел", "Analysis outdated")}
              </span>
            )}
          </div>
          <div className="clinical-grid">
            <section className="panel transcript-panel">
              <div className="panel-heading">
                <h2>{t("Текст разговора", "Conversation")}</h2>
                <span className="subtle">
                  v{e.input_version} · {segments.length}{" "}
                  {t("фрагментов", "segments")}
                </span>
              </div>
              <div className="transcript-tools">
                <span>
                  <span className="green-dot" />
                  {e.scenario_id
                    ? t("Подготовленный сценарий", "Prepared scenario")
                    : t("Ручной ввод", "Manual input")}
                </span>
                {e.analysis && !e.analysis_stale && (
                  <button
                    className="text-button"
                    onClick={() => setTranslation(!translation)}
                  >
                    <Globe size={15} />
                    {translation
                      ? t("Оригинал", "Original")
                      : t("Демо-перевод", "Demo translation")}
                  </button>
                )}
              </div>
              {translation && e.analysis && !e.analysis_stale ? (
                <div className="translation-box">
                  <span className="tiny-label">
                    {t(
                      "ПОДГОТОВЛЕННЫЙ ДЕМО-ПЕРЕВОД",
                      "PREPARED DEMO TRANSLATION",
                    )}
                  </span>
                  <p>{e.analysis.translation}</p>
                  <Button onClick={() => setTranslation(false)}>
                    {t("Вернуться к оригиналу", "Back to original")}
                  </Button>
                </div>
              ) : (
                <div className="transcript-content">
                  {segments.length ? (
                    segments.map((s, i) => (
                      <div
                        className={
                          "transcript-segment " +
                          (focusSource === i ? "highlighted" : "")
                        }
                        id={"source-" + i}
                        key={i}
                      >
                        <div className="segment-meta">
                          <span
                            className={
                              "speaker " +
                              (/врач|doctor/i.test(s.speaker) ? "doctor" : "")
                            }
                          >
                            {s.speaker || t("Участник", "Speaker")}
                          </span>
                          <span>{s.time || "—"}</span>
                          <button
                            className="icon-button"
                            aria-label={"Удалить фрагмент " + (i + 1)}
                            onClick={() => {
                              setSegments(segments.filter((_, j) => i !== j));
                              setTextDirty(true);
                            }}
                          >
                            <X size={13} />
                          </button>
                        </div>
                        <textarea
                          aria-label={"Текст фрагмента " + (i + 1)}
                          value={s.text}
                          rows={Math.max(2, Math.ceil(s.text.length / 65))}
                          maxLength={20000}
                          onChange={(ev) => {
                            setSegments(
                              segments.map((seg, j) =>
                                i === j
                                  ? { ...seg, text: ev.target.value }
                                  : seg,
                              ),
                            );
                            setTextDirty(true);
                          }}
                        />
                      </div>
                    ))
                  ) : (
                    <Empty
                      icon={BookOpen}
                      title={t(
                        "Добавьте текст приёма",
                        "Add consultation text",
                      )}
                      text={t(
                        "Запишите разговор или краткие заметки вручную. Карточка также доступна для ручного заполнения.",
                        "Enter the conversation or brief notes manually. You can also fill in the record yourself.",
                      )}
                    />
                  )}
                </div>
              )}
              <div className="transcript-bottom">
                <Button
                  variant="ghost"
                  disabled={!!job}
                  onClick={() => {
                    setSegments([
                      ...segments,
                      {
                        speaker: segments.length % 2 ? "Врач" : "Пациент",
                        text: "",
                        time: "",
                      },
                    ]);
                    setTextDirty(true);
                  }}
                >
                  <Plus size={16} />
                  {t("Добавить фрагмент", "Add segment")}
                </Button>
                <Button
                  disabled={!textDirty || !!busy || !!job}
                  onClick={() =>
                    action("saveText", async () => {
                      await saveText();
                      notify("Текст сохранён");
                    })
                  }
                >
                  {busy === "saveText" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Check size={15} />
                  )}{" "}
                  {t("Сохранить текст", "Save text")}
                </Button>
              </div>
              <div className="process-area">
                <Button
                  variant="primary"
                  disabled={!!busy || !!job || !e.scenario_id || textDirty}
                  onClick={() =>
                    action("process", async () => {
                      if (cardDirty) await saveCard();
                      const j = await api(
                        "/encounters/" + e.id + "/process",
                        "POST",
                      );
                      setJob(j.id);
                      setStage("queued");
                    })
                  }
                >
                  {job ? (
                    <Loader2 className="spin" size={17} />
                  ) : (
                    <FileText size={17} />
                  )}{" "}
                  {job
                    ? t("Демо-разбор…", "Demo processing…")
                    : t("Запустить демо-разбор", "Run demo analysis")}
                  <ArrowRight size={16} />
                </Button>
                <p>
                  {job
                    ? t(
                        "Подготовленный результат · имитация обработки",
                        "Prepared result · simulated processing",
                      )
                    : e.scenario_id
                      ? t(
                          "Для исходного текста выбранного сценария",
                          "For the original text of this scenario",
                        )
                      : t(
                          "Для ручного текста заполните карточку самостоятельно",
                          "Fill in the record manually for custom text",
                        )}
                </p>
                {job && (
                  <div className="processing-track">
                    <span
                      style={{ width: stage === "queued" ? "30%" : "75%" }}
                    />
                  </div>
                )}
              </div>
            </section>
            <section className="panel clinical-card">
              <div className="panel-heading">
                <h2>{t("Карточка приёма", "Consultation record")}</h2>
                <span className="badge green">
                  {confirmed}/{filled} {t("проверено", "reviewed")}
                </span>
              </div>
              {e.analysis && (
                <div className="analysis-summary">
                  <span className="tiny-label">
                    <FileText size={13} />
                    {t("ДЕМО-РЕЗЮМЕ", "DEMO SUMMARY")}
                  </span>
                  <p>{e.analysis.summary}</p>
                  {e.analysis.missing?.length > 0 && (
                    <details>
                      <summary>
                        {t("Требует уточнения", "Needs clarification")} ·{" "}
                        {e.analysis.missing.length}
                      </summary>
                      <ul>
                        {e.analysis.missing.map((m: string) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              )}
              <div className="card-fields">
                {Object.entries(FIELD_LABELS).map(([key, labels]) => (
                  <div
                    className={
                      "clinical-field " +
                      (card[key].status === "conflict" ? "conflict" : "")
                    }
                    key={key}
                  >
                    <div className="clinical-label">
                      <label htmlFor={"field-" + key}>{t(...labels)}</label>
                      <span className={"field-status " + card[key].status}>
                        {STATUS[card[key].status]}
                      </span>
                    </div>
                    <textarea
                      id={"field-" + key}
                      value={card[key].value}
                      rows={2}
                      maxLength={10000}
                      placeholder={t(
                        "Не указано — заполните вручную",
                        "Not specified — enter manually",
                      )}
                      onChange={(ev) => setField(key, ev.target.value)}
                    />
                    <div className="field-bottom">
                      {card[key].source !== null &&
                      e.analysis &&
                      !e.analysis_stale ? (
                        <button
                          className="source-link"
                          onClick={() => {
                            setTranslation(false);
                            setFocusSource(card[key].source);
                            setTimeout(
                              () =>
                                document
                                  .getElementById("source-" + card[key].source)
                                  ?.scrollIntoView({
                                    behavior: "smooth",
                                    block: "center",
                                  }),
                              30,
                            );
                          }}
                        >
                          <BookOpen size={12} />
                          {t("Источник", "Source")} ·{" "}
                          {(card[key].source || 0) + 1}
                        </button>
                      ) : (
                        <span className="subtle">
                          {t("Ручное заполнение", "Manual input")}
                        </span>
                      )}
                      <button
                        className={
                          "confirm-field " +
                          (card[key].status === "confirmed" ? "checked" : "")
                        }
                        disabled={!card[key].value.trim()}
                        onClick={() => confirmField(key)}
                      >
                        <Check size={13} />
                        {card[key].status === "confirmed"
                          ? t("Подтверждено", "Confirmed")
                          : t("Подтвердить", "Confirm")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="notes-field">
                <label className="field">
                  {t("Заметки врача", "Doctor’s notes")}
                  <textarea
                    rows={3}
                    maxLength={10000}
                    value={notes}
                    onChange={(ev) => {
                      setNotes(ev.target.value);
                      setCardDirty(true);
                    }}
                    placeholder={t(
                      "Дополнительные сведения и уточнения",
                      "Additional details and clarifications",
                    )}
                  />
                </label>
              </div>
              <div className="card-actions">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setCard(
                      Object.fromEntries(
                        Object.entries(card).map(([k, v]) => [
                          k,
                          v.value.trim() && v.status !== "conflict"
                            ? { ...v, status: "confirmed" }
                            : v,
                        ]),
                      ),
                    );
                    setCardDirty(true);
                  }}
                >
                  <CheckCheck size={15} />
                  {t("Подтвердить без конфликтов", "Confirm non-conflicting")}
                </Button>
                <Button
                  variant="primary"
                  disabled={!cardDirty || !!busy}
                  onClick={() =>
                    action("saveCard", async () => {
                      await saveCard();
                      notify("Карточка сохранена");
                    })
                  }
                >
                  {busy === "saveCard" ? (
                    <Loader2 className="spin" size={16} />
                  ) : (
                    <Check size={16} />
                  )}{" "}
                  {t("Сохранить", "Save")}
                </Button>
              </div>
            </section>
          </div>
          {e.analysis && (
            <section className="panel suggested-docs">
              <div className="panel-heading">
                <h2>{t("Предложенные документы", "Suggested documents")}</h2>
                <span className="tiny-label">
                  <FileText size={13} />
                  {t("Из сведений приёма", "From visit details")}
                </span>
              </div>
              <div className="suggestion-grid">
                {e.analysis.suggestions.map((s: any) => (
                  <button
                    key={s.type}
                    onClick={() => {
                      setSuggestionsOpen(true);
                    }}
                  >
                    <span className="document-icon">
                      <FileText size={21} />
                    </span>
                    <div>
                      <strong>{t(...TEMPLATES[s.type])}</strong>
                      <p>{s.reason}</p>
                    </div>
                    <ArrowUpRight size={18} />
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
      {tab === "attachments" && (
        <section className="panel">
          <div className="panel-heading">
            <h2>{t("Материалы от клиники", "Clinic attachments")}</h2>
            <Button
              variant="primary"
              disabled={!!busy}
              onClick={() => uploadRef.current?.click()}
            >
              <Plus size={16} />
              {t("Прикрепить справку", "Attach a document")}
            </Button>
            <input
              hidden
              ref={uploadRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(ev) => {
                const file = ev.target.files?.[0];
                if (!file) return;
                ev.target.value = "";
                if (file.size > 20 * 1024 * 1024) {
                  notify("Максимальный размер — 20 МБ", true);
                  return;
                }
                action("upload", async () => {
                  const data = new FormData();
                  data.append("file", file);
                  await api(
                    "/encounters/" + e.id + "/attachments",
                    "POST",
                    data,
                  );
                  setEncounter(await api("/encounters/" + e.id));
                  notify("Файл прикреплён от имени клиники");
                });
              }}
            />
          </div>
          {e.attachments.length ? (
            <div className="document-list">
              {e.attachments.map((a) => (
                <div className="attachment-row" key={a.id}>
                  <span className="document-icon">
                    <Paperclip size={20} />
                  </span>
                  <div>
                    <strong>{a.name}</strong>
                    <span>
                      {a.source} · {(a.size / 1024).toFixed(1)} КБ ·{" "}
                      {date(a.created)}
                    </span>
                  </div>
                  <a
                    className="button"
                    href={"/api/attachments/" + a.id + "/file"}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("Открыть", "Open")}
                    <ArrowUpRight size={15} />
                  </a>
                  <button
                    className="icon-button"
                    aria-label={"Удалить вложение " + a.name}
                    onClick={() =>
                      ask("Удалить вложение?", a.name, async () => {
                        await api("/attachments/" + a.id, "DELETE");
                        setEncounter(await api("/encounters/" + e.id));
                        notify("Вложение удалено");
                      })
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              icon={Paperclip}
              title={t(
                "Добавьте справку или исследование",
                "Attach a document or test result",
              )}
              text={t(
                "PDF, JPEG или PNG до 20 МБ. Файл будет сохранён; распознавание содержимого пока не подключено.",
                "PDF, JPEG or PNG up to 20 MB. The file is saved; content recognition is not connected.",
              )}
            >
              <Button onClick={() => uploadRef.current?.click()}>
                <Paperclip size={16} />
                {t("Выбрать файл", "Choose file")}
              </Button>
            </Empty>
          )}
          <div className="panel-foot">
            <ShieldCheck size={15} />
            {t(
              "Файлы доступны только после входа в рабочее место.",
              "Files are accessible only after signing in.",
            )}
          </div>
        </section>
      )}
      {tab === "documents" && (
        <section className="panel">
          <div className="panel-heading">
            <h2>{t("Документы приёма", "Visit documents")}</h2>
          </div>
          <div className="template-grid">
            {Object.entries(TEMPLATES).map(([type, labels]) => (
              <button
                key={type}
                onClick={() => {
                  setDocType(type);
                  setStudy("");
                  setReason("");
                  setDocNotes(notes);
                  setDocLang(lang);
                }}
              >
                <FileText size={22} />
                <strong>{t(...labels)}</strong>
                <span>
                  {t("Создать черновик", "Create draft")}
                  <Plus size={15} />
                </span>
              </button>
            ))}
          </div>
          {e.documents.length ? (
            <div className="document-list">
              {e.documents.map((d) => (
                <button
                  className="document-row"
                  key={d.id}
                  onClick={() => action("doc", () => openDoc(d.id))}
                >
                  <span className="document-icon">
                    <FileText size={21} />
                  </span>
                  <div>
                    <strong>{t(...TEMPLATES[d.type])}</strong>
                    <span>
                      v{d.version} · {date(d.created)}
                    </span>
                  </div>
                  <span
                    className={
                      "badge " + (d.status === "reviewed" ? "green" : "")
                    }
                  >
                    {d.status === "reviewed"
                      ? t("Проверен", "Reviewed")
                      : t("Черновик", "Draft")}
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          ) : (
            <Empty
              icon={FileText}
              title={t("Выберите шаблон выше", "Choose a template above")}
              text={t(
                "Документ сохранит снимок сведений. Изменения в карточке не меняют готовые версии.",
                "Each document stores a snapshot. Later changes to the record do not change saved versions.",
              )}
            />
          )}
        </section>
      )}
      {docType && (
        <Modal title={t(...TEMPLATES[docType])} onClose={() => setDocType("")}>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              action("createDoc", async () => {
                if (cardDirty) await saveCard();
                if (textDirty) await saveText();
                const d = await api(
                  "/encounters/" + e.id + "/documents",
                  "POST",
                  {
                    type: docType,
                    language: docLang,
                    study,
                    reason,
                    notes: docNotes,
                  },
                );
                setEncounter(await api("/encounters/" + e.id));
                await refresh();
                setDocType("");
                await openDoc(d.id);
                notify("Черновик сохранён");
              });
            }}
          >
            <div className="notice">
              <FileText size={17} />
              {t(
                "Учебный образец. Проверьте карточку перед созданием и документ перед экспортом.",
                "Educational sample. Review the record before creating a document and review the document before export.",
              )}
            </div>
            <label className="field">
              {t("Язык заголовков документа", "Document heading language")}
              <select
                value={docLang}
                onChange={(ev) => setDocLang(ev.target.value)}
              >
                <option value="ru">Русский</option>
                <option value="en">English</option>
              </select>
            </label>
            {docLang === "en" && (
              <p className="hint">
                {t(
                  "Медицинские значения сохраняются на исходном языке. Автоматический перевод произвольного текста не подключён.",
                  "Clinical values remain in their original language. Arbitrary-text translation is not connected.",
                )}
              </p>
            )}
            {docType === "referral" && (
              <>
                <label className="field">
                  {t("Исследование", "Requested test")}
                  <input
                    required
                    maxLength={2000}
                    value={study}
                    onChange={(ev) => setStudy(ev.target.value)}
                    placeholder={t(
                      "Определяется врачом",
                      "Chosen by the doctor",
                    )}
                  />
                </label>
                <label className="field">
                  {t("Основание", "Reason")}
                  <textarea
                    required
                    maxLength={4000}
                    rows={3}
                    value={reason}
                    onChange={(ev) => setReason(ev.target.value)}
                  />
                </label>
              </>
            )}
            <label className="field">
              {t("Примечания к документу", "Document notes")}
              <textarea
                value={docNotes}
                maxLength={10000}
                rows={3}
                onChange={(ev) => setDocNotes(ev.target.value)}
              />
            </label>
            <div className="modal-actions">
              <Button onClick={() => setDocType("")}>
                {t("Отмена", "Cancel")}
              </Button>
              <Button variant="primary" type="submit" disabled={!!busy}>
                {busy === "createDoc" ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <FileText size={16} />
                )}{" "}
                {t("Создать черновик", "Create draft")}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
function DocumentModal({
  doc,
  edit,
  close,
  lang,
  busy,
  review,
  exportDoc,
  remove,
}: {
  doc: Doc;
  edit: (body: any) => Promise<void>;
  close: () => void;
  lang: string;
  busy: boolean;
  review: () => void;
  exportDoc: (f: string) => void;
  remove: () => void;
}) {
  const s = doc.snapshot;
  const [editing, setEditing] = useState(false),
    [contents, setContents] = useState<any>(() => contentsFromSnapshot(s)),
    [editBusy, setEditBusy] = useState(false),
    [editError, setEditError] = useState("");
  async function saveEdited(reviewed: boolean) {
    setEditBusy(true);
    setEditError("");
    try {
      await edit({ ...contents, reviewed });
      setEditing(false);
    } catch (e: any) {
      setEditError(e.message);
    } finally {
      setEditBusy(false);
    }
  }

  const en = s.language === "en";
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const rows: [string, string][] = [
    [en ? "Patient" : "Пациент", s.patient.name],
    [en ? "Date of birth" : "Дата рождения", s.patient.birth_date || "—"],
    [en ? "Visit date" : "Дата приёма", date(s.date)],
    [en ? "Doctor" : "Врач", s.profile.doctor_name],
    [en ? "Clinic" : "Клиника", s.profile.clinic_name],
  ];
  for (const [key, ru, eng] of [
    ["specialty", "Специальность", "Specialty"],
    ["position", "Должность", "Position"],
    ["clinic_address", "Адрес клиники", "Clinic address"],
  ])
    if (s.profile[key]) rows.push([en ? eng : ru, s.profile[key]]);
  if (doc.type === "protocol")
    Object.entries(FIELD_LABELS).forEach(([k, labels]) =>
      rows.push([
        labels[en ? 1 : 0],
        s.fields[k]?.value || (en ? "Not specified" : "Не указано"),
      ]),
    );
  if (doc.type === "referral")
    rows.push(
      [en ? "Requested test" : "Исследование", s.study || "—"],
      [en ? "Reason" : "Основание", s.reason || "—"],
    );
  if (doc.type === "attendance")
    rows.push([
      en ? "Statement" : "Содержание",
      en
        ? s.statement ||
          "The patient attended the consultation on the date above."
        : s.statement || "Пациент посетил приём в указанную дату.",
    ]);
  if (s.profile.signature_text)
    rows.push([
      en ? "Signature line" : "Строка подписи",
      s.profile.signature_text,
    ]);
  if (s.notes) rows.push([en ? "Doctor’s notes" : "Заметки врача", s.notes]);
  const unconfirmed =
    doc.type === "protocol" &&
    Object.values(s.fields).some(
      (v: any) => v.value.trim() && v.status !== "confirmed",
    );
  return (
    <Modal
      title={t("Просмотр документа", "Document preview")}
      onClose={close}
      wide
    >
      <div className="document-toolbar no-print">
        <span
          className={"badge " + (doc.status === "reviewed" ? "green" : "amber")}
        >
          {doc.status === "reviewed"
            ? t("Проверен", "Reviewed")
            : t("Черновик", "Draft")}{" "}
          · v{doc.version}
        </span>
        <span className="subtle">
          {t("Снимок данных при создании", "Snapshot from creation time")}
        </span>
        <button
          className="icon-button"
          aria-label="Удалить документ"
          onClick={remove}
        >
          <Trash2 size={17} />
        </button>
      </div>
      {doc.status === "draft" && (
        <button
          className="button draft-edit-button"
          onClick={() => {
            setContents(contentsFromSnapshot(s));
            setEditing(!editing);
          }}
        >
          {editing ? "Вернуться к просмотру" : "Редактировать поля"}
        </button>
      )}
      {editing ? (
        <form
          className="draft-editor"
          onSubmit={(ev) => {
            ev.preventDefault();
            saveEdited(false);
          }}
        >
          <ContentFields
            value={contents}
            onChange={setContents}
            type={doc.type}
          />
          {editError && <p role="alert">{editError}</p>}
          <div className="button-row">
            <button className="button" disabled={editBusy}>
              Сохранить черновик
            </button>
            <button
              className="button primary"
              type="button"
              disabled={editBusy}
              onClick={(ev) => {
                if (ev.currentTarget.closest("form")?.reportValidity())
                  saveEdited(true);
              }}
            >
              Сохранить и подтвердить
            </button>
          </div>
          <p className="hint">
            Подтверждая, вы принимаете все сведения документа. После
            подтверждения версия неизменяема.
          </p>
        </form>
      ) : (
        <article className="document-paper">
          <div className="paper-disclaimer">
            {en
              ? "EDUCATIONAL DEMONSTRATION · NOT AN OFFICIAL DOCUMENT"
              : "УЧЕБНЫЙ ОБРАЗЕЦ · НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ"}
          </div>
          <h1>{TEMPLATES[doc.type][en ? 1 : 0]}</h1>
          {rows.map(([label, value], i) => (
            <div className="paper-field" key={i}>
              <strong>{label}</strong>
              <p>{value}</p>
            </div>
          ))}
          <div className="paper-sign">
            {en ? "Signature" : "Подпись"}: ____________________
          </div>
          <footer>Приём · {s.version_label}</footer>
        </article>
      )}
      {!editing && unconfirmed && (
        <div className="notice warning no-print">
          <AlertCircle size={17} />
          {t(
            "В снимке есть неподтверждённые поля. Подтвердите их в карточке, сохраните и создайте новую версию протокола.",
            "This snapshot has unconfirmed fields. Confirm them in the record, save, and create a new protocol version.",
          )}
        </div>
      )}
      {!editing && (
        <div className="document-actions no-print">
          {doc.status === "draft" ? (
            <Button
              variant="primary"
              disabled={busy || unconfirmed}
              onClick={review}
            >
              <CheckCheck size={17} />
              {t("Проверено врачом", "Reviewed by doctor")}
            </Button>
          ) : (
            <>
              <Button disabled={busy} onClick={() => exportDoc("docx")}>
                <Download size={16} />
                DOCX
              </Button>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => exportDoc("pdf")}
              >
                <Download size={16} />
                PDF
              </Button>
              <Button disabled={busy} onClick={() => window.print()}>
                <Printer size={16} />
                {t("Печать", "Print")}
              </Button>
            </>
          )}
          <Button onClick={close}>{t("Закрыть", "Close")}</Button>
        </div>
      )}
    </Modal>
  );
}
const root = document.getElementById("root")!;
if (location.pathname === "/") hydrateRoot(root, <App />);
else createRoot(root).render(<App />);
if ("serviceWorker" in navigator && import.meta.env?.PROD)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
