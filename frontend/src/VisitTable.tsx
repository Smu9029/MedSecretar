import { VisitActions } from "./VisitActions";
import { tr } from "./i18n";
import { FileText } from "./WorkspaceIcons";
import type { Visit } from "./domain";
import { date, initials } from "./domain";

export function VisitTable({
  rows,
  open,
  lang,
  remove,
}: {
  rows: Visit[];
  open: (id: string) => void;
  lang: string;
  remove: (visit: Visit) => void;
}) {
  return (
    <ul
      className="visit-list"
      aria-label={lang === "ru" ? tr("Список приёмов") : "Visit list"}
    >
      {rows.map((visit) => (
        <li key={visit.id}>
          <button
            className="visit-list-row"
            onClick={() => open(visit.id)}
            aria-label={
              (lang === "ru" ? tr("Открыть приём ") : "Open visit ") +
              visit.patient_name
            }
          >
            <span className="avatar">{initials(visit.patient_name)}</span>
            <span className="visit-list-person">
              <strong>{visit.patient_name}</strong>
              <span>{visit.title}</span>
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
                  ? tr("Завершён")
                  : "Completed"
                : lang === "ru"
                  ? tr("В работе")
                  : "In progress"}
            </span>
            <span
              className="visit-list-docs"
              aria-label={
                (lang === "ru" ? tr("Документы: ") : "Documents: ") +
                visit.documents_count
              }
            >
              <FileText size={15} />
              {visit.documents_count}
            </span>
          </button>
          <VisitActions
            visit={visit}
            lang={lang}
            openVisit={() => open(visit.id)}
            remove={() => remove(visit)}
          />
        </li>
      ))}
    </ul>
  );
}
