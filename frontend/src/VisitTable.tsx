import { ChevronRight, FileText } from "./WorkspaceIcons";
import type { Visit } from "./domain";
import { date, initials } from "./domain";

export function VisitTable({
  rows,
  open,
  lang,
}: {
  rows: Visit[];
  open: (id: string) => void;
  lang: string;
}) {
  return (
    <ul
      className="visit-list"
      aria-label={lang === "ru" ? "Список приёмов" : "Visit list"}
    >
      {rows.map((visit) => (
        <li key={visit.id}>
          <button
            className="visit-list-row"
            onClick={() => open(visit.id)}
            aria-label={
              (lang === "ru" ? "Открыть приём " : "Open visit ") +
              visit.patient_name
            }
          >
            <span className="avatar">{initials(visit.patient_name)}</span>
            <span className="visit-list-person">
              <strong>{visit.patient_name}</strong>
              <span>
                {visit.title}
                {visit.scenario_id
                  ? lang === "ru"
                    ? " · Демо"
                    : " · Demo"
                  : ""}
              </span>
            </span>
            <time className="visit-list-date" dateTime={visit.date}>
              {date(visit.date)}
            </time>
            <span
              className={
                "visit-list-status " +
                (visit.status === "completed" ? "completed" : "")
              }
            >
              {visit.status === "completed"
                ? lang === "ru"
                  ? "Завершён"
                  : "Completed"
                : lang === "ru"
                  ? "В работе"
                  : "In progress"}
            </span>
            <span
              className="visit-list-docs"
              aria-label={
                (lang === "ru" ? "Документы: " : "Documents: ") +
                visit.documents_count
              }
            >
              <FileText size={15} />
              {visit.documents_count}
            </span>
            <ChevronRight size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}
