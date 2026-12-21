import { createPortal } from "react-dom";
import { matchesPatient } from "./patient-search";
import { PatientActions } from "./PatientActions";
import { Count } from "./Count";
import { visitRoute } from "./domain";
import { useLanguage } from "./i18n";
import { L, tr } from "./i18n";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Files,
  FileText,
  Globe,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
  UserRound,
  X,
} from "./WorkspaceIcons";
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react";
import { applyPreferences, IdleGuard } from "./account-utils";
import { api, download } from "./api";
import Login from "./Login";
import LoadingScreen from "./LoadingScreen";
import { AppearanceControl } from "./AppearanceControl";

import { DocumentModal } from "./DocumentModal";
import type { Doc, Encounter, Page, Patient, Visit } from "./domain";
import { date, initials, TEMPLATES, pageForHash, pathForPage } from "./domain";
import { PatientModal, type PatientDestination } from "./PatientForms";
import {
  Button,
  Empty,
  Filter,
  Modal,
  PageHeading,
  SearchBar,
  CompactSearch,
} from "./ui";
import { VisitTable } from "./VisitTable";
import { VisitSheetSession } from "./visit-sheet-session";
import { VisitWorkspace } from "./VisitWorkspace";
const Account = lazy(() => import("./Account"));
import Library from "./Library";
import { loadForms } from "./library-data";
import { NewVisitButton } from "./NewVisitButton";

export default function App() {
  const [user, setUser] = useState<any>(null),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      void loadForms().catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [user]);
  const [entering, setEntering] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [page, setPage] = useState<Page>(() => pageForHash(location.hash)),
    [menu, setMenu] = useState(false);
  const { lang, changeLang } = useLanguage();
  const [patients, setPatients] = useState<Patient[]>([]),
    [visits, setVisits] = useState<Visit[]>([]),
    [docs, setDocs] = useState<Doc[]>([]),
    [profile, setProfile] = useState({ doctor_name: "", clinic_name: "" }),
    [scenarios, setScenarios] = useState<any[]>([]);
  const [patientList, setPatientList] = useState<PatientDestination>("active");
  const [patientTarget, setPatientTarget] = useState<PatientDestination | null>(
    null,
  );
  const [patientPage, setPatientPage] = useState(0);
  const [visit, setVisit] = useState<Encounter | null>(null),
    [modal, setModal] = useState<"patient" | "demo" | null>(null),
    [patientEdit, setPatientEdit] = useState<Patient | null>(null),
    [docOpen, setDocOpen] = useState<Doc | null>(null);
  const [toast, setToast] = useState<{ text: string; error: boolean; dialog?: Element } | null>(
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
  useEffect(() => { if (!loading && !user) VisitSheetSession.clearAll(); }, [loading, user]);
  useEffect(() => setPatientPage(0), [search, patientList]);
  const [smallScreen, setSmallScreen] = useState(
    () => window.matchMedia("(max-width: 1023px)").matches,
  );
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  function notify(text: string, error = false) {
    // A native modal makes notifications outside it inert and obscures them.
    const dialog = error ? Array.from(document.querySelectorAll("dialog:modal")).at(-1) : undefined;
    setToast({ text, error, dialog });
  }
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 5500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    api("/auth/me")
      .then(async (currentUser) => {
        await refresh();
        setUser(currentUser);
      })
      .catch((error) => {
        if (error.status !== 401) setLoadError("Не удалось подключиться.");
      })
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
    if (location.pathname === "/" || location.pathname === "") {
      history.replaceState(
        { surface: "workspace" },
        "",
        "/app" + location.hash,
      );
    }
    const navigate = () => {
      if (location.pathname === "/" || location.pathname === "") {
        history.replaceState(
          { surface: "workspace" },
          "",
          "/app" + location.hash,
        );
      }
      setMenu(false);
      setDocOpen(null);
      setModal(null);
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
  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const resize = () => {
      setSmallScreen(media.matches);
      if (!media.matches) setMenu(false);
    };
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector(".main")?.scrollTo(0, 0);
  }, [page]);
  useEffect(() => {
    if (!menu || (!smallScreen && page !== "settings")) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>("#app-navigation button")
        ?.focus();
    });
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeNavigation();
      }
    };
    window.addEventListener("keydown", escape);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", escape);
    };
  }, [menu, smallScreen, page]);
  function closeNavigation() {
    setMenu(false);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".mobile-menu")?.focus());
  }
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
      api("/preferences")
        .then((p) => {
          applyPreferences({
            ...p,
            appearance:
              document.documentElement.dataset.themeChoice ?? p.appearance,
          });
          if (!location.hash)
            setPage(p.start_page === "dashboard" ? "encounters" : p.start_page);
        })
        .catch(() => {});
    }
  }, [user]);
  useEffect(() => {
    if (!user) return;
    let active = true;
    const restoreVisit = () => {
      const route = visitRoute(location.hash);
      if (!route || route.id === visit?.id) return;
      api<Encounter>("/encounters/" + encodeURIComponent(route.id))
        .then((next) => {
          if (active && visitRoute(location.hash)?.id === next.id) {
            setVisit(next);
            setPage("visit");
          }
        })
        .catch((error) => {
          if (active) {
            notify(error.message, true);
            setPage("encounters");
          }
        });
    };
    restoreVisit();
    window.addEventListener("hashchange", restoreVisit);
    window.addEventListener("popstate", restoreVisit);
    return () => {
      active = false;
      window.removeEventListener("hashchange", restoreVisit);
      window.removeEventListener("popstate", restoreVisit);
    };
  }, [user, visit?.id]);
  useLayoutEffect(() => {
    document.documentElement.dataset.appOpen = "true";
  }, []);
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
      !window.confirm(tr("Есть несохранённые изменения. Покинуть приём?"))
    )
      return;
    setDirty(false);
    setModal(null);
    setPage(p === "dashboard" ? "encounters" : p);
    history.replaceState(null, "", pathForPage(p));
    setSearch("");
    setFilter("all");
    setMenu(false);
  }
  async function startNewVisit() {
    await action("newVisit", async () => {
      const e = await api<Encounter>("/encounters", "POST", {
        new_patient: true,
      });
      setVisit(e);
      setDirty(false);
      setModal(null);
      setMenu(false);
      history.pushState(null, "", "/app#visit/" + encodeURIComponent(e.id));
      setPage("visit");
      await refresh();
    });
  }
  async function openVisit(id: string) {
    if (
      dirty &&
      !window.confirm(tr("Есть несохранённые изменения. Покинуть приём?"))
    )
      return;
    await action("open", async () => {
      const e = await api<Encounter>("/encounters/" + id);
      setDirty(false);
      setVisit(e);
      history.pushState(null, "", "/app#visit/" + encodeURIComponent(e.id));
      setPage("visit");
      setMenu(false);
    });
  }
  const ask = (title: string, text: string, run: () => Promise<void>) =>
    setConfirm({ title, text, run });
  const patientSearch = search.trim().toLocaleLowerCase();
  const filteredPatients = patients.filter(
    (p) =>
      matchesPatient(p, patientSearch) &&
      (patientList === "archive"
        ? !!p.archived
        : patientList === "tracked"
          ? !!p.tracked
          : !p.archived),
  );
  useEffect(() => {
    setPatientPage((p) =>
      Math.min(p, Math.max(0, Math.ceil(filteredPatients.length / 50) - 1)),
    );
  }, [filteredPatients.length]);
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
  const nav: [Page, any, string, string][] = [
    ["patients", Users, "Пациенты", "Patients"],
    ["encounters", LayoutDashboard, "Главная", "Home"],
    ["documents", Files, "Протоколы", "Records"],
    ["library", BookOpen, "Бланки", "Blank forms"],
  ];
  const toastNode = toast && (
    <div
      className={"toast " + (toast.error ? "error" : "")}
      role={toast.error ? "alert" : "status"}
    >
      {toast.error ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}
      <span>{tr(toast.text)}</span>
      <button
        aria-label={tr("Закрыть уведомление")}
        onClick={() => setToast(null)}
      >
        <X size={16} />
      </button>
    </div>
  );
  function renderContent() {
    if (loading) return null;
    if (!user)
      return (
        <>
          <Login
            onLogin={async () => {
              const currentUser = await api("/auth/me");
              await refresh();
              setUser(currentUser);
            }}
            notify={notify}
            onBusyChange={setEntering}
          />
          {toastNode}
        </>
      );
    return (
      <div className="app-shell" data-page={page}>
        <IdleGuard />
        <aside
          inert={(smallScreen || page === "settings") && !menu}
          className={"sidebar " + (menu ? "visible" : "")}
        >
          <a
            href="/app"
            className="brand-link"
            onClick={(e) => {
              e.preventDefault();
              go("encounters");
            }}
          >
            <span className="workspace-wordmark">
              <L text="Приём" />
            </span>
          </a>
          <nav
            id="app-navigation"
            aria-label={t("Разделы приложения", "Application navigation")}
          >
            {nav
              .filter(([p]) => p === "encounters")
              .map(([p, Icon, ru, en]) => (
                <button
                  key={p}
                  aria-current={
                    page === p || (p === "encounters" && page === "visit")
                      ? "page"
                      : undefined
                  }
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
                    <Count
                      value={patients.filter((p) => !p.archived).length}
                      className="nav-count"
                    />
                  )}
                </button>
              ))}
            <div className="nav-children">
              {nav
                .filter(([p]) => p !== "encounters")
                .map(([p, Icon, ru, en]) => (
                  <button
                    key={p}
                    aria-current={
                      page === p || (p === "encounters" && page === "visit")
                        ? "page"
                        : undefined
                    }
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
                      <Count
                        value={patients.filter((p) => !p.archived).length}
                        className="nav-count"
                      />
                    )}
                  </button>
                ))}
            </div>
          </nav>
          <div className="sidebar-bottom">
            <div className="doctor-profile">
              <button
                className={
                  "sidebar-account " + (page === "settings" ? "active" : "")
                }
                aria-label={t("Открыть настройки", "Open settings")}
                aria-current={page === "settings" ? "page" : undefined}
                onClick={() => go("settings")}
              >
                <span className="avatar">
                  <UserRound size={18} />
                </span>
                <span className="sidebar-account-copy">
                  <strong>{t("Профиль", "Profile")}</strong>
                  <span>{t("Настройки", "Settings")}</span>
                </span>
              </button>
              <button
                className="icon-button"
                aria-label={tr("Выйти")}
                onClick={() => {
                  if (dirty && !window.confirm(tr("Выйти без сохранения?")))
                    return;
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
        <button
          className={"menu-scrim" + (menu ? " is-open" : "")}
          aria-label={tr("Закрыть меню")}
          aria-hidden={!menu}
          tabIndex={menu ? 0 : -1}
          onClick={closeNavigation}
        />
        <main
          className={"main" + (page === "settings" ? " main-settings" : "")}
          inert={(smallScreen || page === "settings") && menu}
        >
          <header className="topbar">
            <div className="topbar-left">
              <button
                className="icon-button mobile-menu"
                aria-label={tr("Меню")}
                aria-expanded={menu}
                aria-controls="app-navigation"
                onClick={() => setMenu(!menu)}
              >
                <Menu size={22} />
              </button>
            </div>
            <div className="topbar-right">
              <AppearanceControl notify={notify} lang={lang} />
              <span className="connection">
                <i />
                {t("Локальный режим", "Local mode")}
              </span>
              <button
                className="language-button"
                onClick={changeLang}
                aria-label={tr("Сменить язык")}
              >
                <Globe size={15} />
                {lang.toUpperCase()}
              </button>
            </div>
          </header>
          <div
            className={
              "page-content" +
              (page !== "settings" && page !== "visit"
                ? " has-new-visit-button"
                : "")
            }
          >
            <Suspense fallback={<LoadingScreen inline />}>
              {page === "patients" && (
                <section className="patient-page">
                  <PageHeading title={t("Пациенты", "Patients")}>
                    <div className="patient-heading-actions">
                      <CompactSearch
                        value={search}
                        set={setSearch}
                        placeholder={t(
                          "Имя или дата рождения",
                          "Name or date of birth",
                        )}
                      />
                      <Button
                        variant="primary"
                        onClick={() => {
                          setPatientEdit(null);
                          setPatientTarget(patientList);
                          setModal("patient");
                        }}
                      >
                        <Plus size={18} />
                        {t("Добавить пациента", "Add patient")}
                      </Button>
                    </div>
                  </PageHeading>

                  <div className="patient-list-toolbar">
                    <div
                      className="patient-list-tabs"
                      aria-label={t("Списки пациентов", "Patient lists")}
                    >
                      {(
                        [
                          [
                            "active",
                            t("Активные", "Active"),
                            patients.filter((p) => !p.archived).length,
                          ],
                          [
                            "tracked",
                            t("Отслеживание", "Watchlist"),
                            patients.filter((p) => p.tracked).length,
                          ],
                          [
                            "archive",
                            t("Архив", "Archive"),
                            patients.filter((p) => p.archived).length,
                          ],
                        ] as const
                      ).map(([key, label, count]) => (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={patientList === key}
                          onClick={() => setPatientList(key)}
                        >
                          {label}
                          <Count value={count} />
                        </button>
                      ))}
                    </div>
                  </div>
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
                                <span className="sr-only">
                                  <L text="Действия" />
                                </span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredPatients
                              .slice(
                                Math.min(
                                  patientPage,
                                  Math.max(
                                    0,
                                    Math.ceil(filteredPatients.length / 50) - 1,
                                  ),
                                ) * 50,
                                (Math.min(
                                  patientPage,
                                  Math.max(
                                    0,
                                    Math.ceil(filteredPatients.length / 50) - 1,
                                  ),
                                ) +
                                  1) *
                                  50,
                              )
                              .map((p) => (
                                <tr key={p.id}>
                                  <td>
                                    <div className="person-cell">
                                      <span className="avatar">
                                        {initials(p.name)}
                                      </span>
                                      <div>
                                        <strong>{p.name}</strong>
                                        {!!p.archived && (
                                          <small className="patient-state">
                                            {t("В архиве", "Archived")}
                                          </small>
                                        )}
                                        {!!p.tracked && (
                                          <small className="patient-state">
                                            {t("Отслеживается", "On watchlist")}
                                          </small>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td
                                    data-label={t(
                                      "Дата рождения",
                                      "Date of birth",
                                    )}
                                  >
                                    {p.birth_date ? date(p.birth_date) : "—"}
                                  </td>
                                  <td data-label={t("Приёмы", "Visits")}>
                                    <Count value={p.encounters_count} />
                                  </td>
                                  <td
                                    className="note-cell"
                                    data-label={t("Примечание", "Note")}
                                  >
                                    {p.note || "—"}
                                  </td>
                                  <td>
                                    <div className="row-actions patient-split-actions">
                                      <Button
                                        onClick={() =>
                                          action("new", async () => {
                                            const e = await api<Encounter>(
                                              "/encounters",
                                              "POST",
                                              { patient_id: p.id },
                                            );
                                            setVisit(e);
                                            history.pushState(null, "", "/app#visit/" + encodeURIComponent(e.id));
                                            setPage("visit");
                                            await refresh();
                                          })
                                        }
                                      >
                                        <Plus size={15} />
                                        {t("Приём", "Visit")}
                                      </Button>
                                      <PatientActions
                                        patient={p}
                                        onEdit={() => {
                                          setPatientEdit(p);
                                          setPatientTarget(null);
                                          setModal("patient");
                                        }}
                                        lang={lang}
                                        ask={ask}
                                        onChanged={refresh}
                                        notify={notify}
                                        compact
                                      />
                                    </div>
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                        {filteredPatients.length > 50 && (
                          <div className="patient-pagination">
                            <Button
                              disabled={patientPage === 0}
                              onClick={() =>
                                setPatientPage((p) => Math.max(0, p - 1))
                              }
                            >
                              {t("Назад", "Previous")}
                            </Button>
                            <span>
                              {t("Страница", "Page")}{" "}
                              {Math.min(
                                patientPage + 1,
                                Math.ceil(filteredPatients.length / 50),
                              )}{" "}
                              /{" "}
                              {Math.ceil(
                                filteredPatients.length / 50,
                              ).toLocaleString(lang)}
                            </span>
                            <Button
                              disabled={
                                (patientPage + 1) * 50 >=
                                filteredPatients.length
                              }
                              onClick={() => setPatientPage((p) => p + 1)}
                            >
                              {t("Далее", "Next")}
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <Empty
                        icon={Users}
                        title={
                          patientSearch
                            ? t("Ничего не найдено", "No matches")
                            : patientList === "archive"
                              ? t("Архив пуст", "Archive is empty")
                              : patientList === "tracked"
                                ? t(
                                    "Нет отслеживаемых пациентов",
                                    "Watchlist is empty",
                                  )
                                : t("В картотеке пока пусто", "No patients yet")
                        }
                        text={
                          patientSearch
                            ? t("Попробуйте другое имя.", "Try another name.")
                            : patientList === "archive"
                              ? t(
                                  "Здесь появятся пациенты, отправленные в архив. Их можно восстановить.",
                                  "Archived patients appear here and can be restored.",
                                )
                              : patientList === "tracked"
                                ? t(
                                    "Добавьте нового пациента или выберите существующего.",
                                    "Add a new patient or choose an existing one.",
                                  )
                                : t(
                                    "Добавьте первого пациента.",
                                    "Add your first patient.",
                                  )
                        }
                      >
                        <Button
                          onClick={() => {
                            setPatientEdit(null);
                            setPatientTarget(patientList);
                            setModal("patient");
                          }}
                        >
                          <Plus size={16} />
                          {t("Добавить пациента", "Add patient")}
                        </Button>
                      </Empty>
                    )}
                  </section>
                </section>
              )}
              {page === "encounters" && (
                <>
                  <PageHeading title={t("Главная", "Home")}>
                    <Button
                      variant="primary"
                      onClick={() => void startNewVisit()}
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
                        remove={(item) =>
                          ask(
                            t("Удалить приём?", "Delete visit?"),
                            `${item.patient_name}. ${t("Будут удалены текст, карточка, вложения и документы этого приёма.", "The transcript, clinical card, attachments and documents of this visit will be deleted.")}`,
                            async () => {
                              await api("/encounters/" + item.id, "DELETE");
                              await refresh();
                              notify(t("Приём удалён", "Visit deleted"));
                            },
                          )
                        }
                        open={openVisit}
                        lang={lang}
                      />
                    ) : (
                      <Empty
                        icon={ClipboardList}
                        title={t("Приёмов пока нет", "No visits found")}
                        text={t("Создайте новый приём.", "Create a new visit.")}
                      >
                        <Button onClick={() => void startNewVisit()}>
                          <Plus size={16} />
                          {t("Новый приём", "New visit")}
                        </Button>
                      </Empty>
                    )}
                  </section>
                </>
              )}
              {page === "library" && <Library lang={lang} notify={notify} />}
              {page === "documents" && (
                <>
                  <PageHeading title={t("Протоколы", "Records")} />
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
                  <section className="panel documents-panel">
                    {filteredDocs.length ? (
                      <div className="document-list protocol-list">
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
                  lang={lang}
                  back={() => go("encounters")}
                  patientDeleted={() => {
                    setDirty(false);
                    setVisit(null);
                    setPage("patients");
                    history.replaceState(null, "", "/app#patients");
                  }}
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
        </main>
        {page !== "settings" &&
          page !== "visit" &&
          !menu &&
          !modal &&
          !docOpen &&
          !confirm && (
            <NewVisitButton
              key={page}
              initiallyCollapsed={page === "library"}
              nearEdge={page === "library"}
              collapseLabel={t("Скрыть кнопку приёма", "Hide new visit button")}
              expandLabel={t("Показать кнопку приёма", "Show new visit button")}
              label={t("Новый приём", "New visit")}
              onClick={() => void startNewVisit()}
            />
          )}
        {modal === "patient" && (
          <PatientModal
            patient={patientEdit}
            destination={patientEdit ? undefined : patientTarget || "active"}
            onDestination={setPatientTarget}
            patients={patients}
            select={
              patientEdit
                ? undefined
                : async (id) => {
                    await action("patient-list", async () => {
                      const target = patientTarget || "active";
                      await api(
                        `/patients/${id}/flags`,
                        "PATCH",
                        target === "archive"
                          ? { archived: true }
                          : target === "tracked"
                            ? { tracked: true }
                            : { archived: false },
                      );
                      setPatientList(target);
                      await refresh();
                      setModal(null);
                      setPatientTarget(null);
                      notify(
                        t("Пациент добавлен в список", "Patient added to list"),
                      );
                    });
                  }
            }
            close={() => {
              setModal(null);
              setPatientTarget(null);
            }}
            save={async (body) => {
              await action("patient", async () => {
                const saved = await api<Patient>(
                  patientEdit ? "/patients/" + patientEdit.id : "/patients",
                  patientEdit ? "PUT" : "POST",
                  body,
                );
                if (
                  !patientEdit &&
                  patientTarget &&
                  patientTarget !== "active"
                ) {
                  await api(
                    `/patients/${saved.id}/flags`,
                    "PATCH",
                    patientTarget === "archive"
                      ? { archived: true }
                      : { tracked: true },
                  );
                }
                if (!patientEdit && patientTarget)
                  setPatientList(patientTarget);
                setPatientTarget(null);
                await refresh();
                setModal(null);
                notify(
                  patientEdit
                    ? tr("Карточка обновлена")
                    : tr("Пациент добавлен"),
                );
              });
            }}
            busy={busy !== ""}
          />
        )}
        {modal === "demo" && (
          <Modal
            title={t("Выберите пример приёма", "Choose a visit example")}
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
                        tr("Открыть пример без сохранения текущих изменений?"),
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
                      history.pushState(null, "", "/app#visit/" + encodeURIComponent(e.id));
                      setPage("visit");
                      setModal(null);
                      await refresh();
                      notify("Пример приёма открыт");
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
                "Результаты примеров подготовлены заранее. Произвольный текст не выдаётся за результат работы нейросети.",
                "Example results are prepared in advance. Arbitrary text is not presented as AI analysis.",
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
                tr("Удалить документ?"),
                tr("Будет удалена только выбранная версия."),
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
          <Modal dismissDisabled={busy === "confirm"} title={confirm.title} onClose={() => setConfirm(null)}>
            <p className="modal-intro">{confirm.text}</p>
            <div className="modal-actions">
              <Button disabled={busy === "confirm"} onClick={() => setConfirm(null)}>
                <L text="Отмена" />
              </Button>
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
                <L text="Подтвердить" />
              </Button>
            </div>
          </Modal>
        )}
        {toast?.dialog?.isConnected ? createPortal(toastNode, toast.dialog) : toastNode}
      </div>
    );
  }
  return (
    <>
      <LoadingScreen active={loading || entering} error={loadError} />
      {renderContent()}
    </>
  );
}
