import { useState } from "react";
import { Plus, ClipboardList } from "./WorkspaceIcons";
import type { Doc, Page, Patient, Visit } from "./domain";
import { Button, Empty, Filter, SearchBar } from "./ui";
import { VisitTable } from "./VisitTable";

export default function Dashboard({
  visits,
  lang,
  openVisit,
  newVisit,
  demo,
}: {
  patients: Patient[];
  visits: Visit[];
  docs: Doc[];
  lang: string;
  doctor: string;
  go: (page: Page) => void;
  openVisit: (id: string) => void;
  newVisit: () => void;
  demo: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const shown = visits.filter(
    (visit) =>
      (visit.patient_name + " " + visit.title)
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (filter === "all" || visit.status === filter),
  );
  return (
    <section className="practice-overview">
      <div className="page-heading">
        <h1>{t("Приёмы", "Visits")}</h1>
        <Button variant="primary" onClick={newVisit}>
          <Plus size={18} />
          {t("Новый приём", "New visit")}
        </Button>
      </div>
      <div className="list-tools">
        <SearchBar
          value={search}
          set={setSearch}
          placeholder={t("Найти пациента или приём", "Find a patient or visit")}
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
      <div className="list-heading">
        <span>{t("Последние приёмы", "Recent visits")}</span>
        <span>
          {t("Найдено", "Found")}: {shown.length}
        </span>
      </div>
      {shown.length ? (
        <VisitTable rows={shown} open={openVisit} lang={lang} />
      ) : (
        <Empty
          icon={ClipboardList}
          title={
            search || filter !== "all"
              ? t("Приёмов не найдено", "No matching visits")
              : t("Здесь появятся ваши приёмы", "Your visits will appear here")
          }
          text={
            search || filter !== "all"
              ? t("Измените поиск или фильтр.", "Try another search or filter.")
              : t(
                  "Добавьте пациента и начните первый приём.",
                  "Add a patient and start your first visit.",
                )
          }
        >
          {!search && filter === "all" && (
            <Button onClick={demo}>
              {t("Открыть учебный пример", "Explore an example")}
            </Button>
          )}
        </Empty>
      )}
    </section>
  );
}
