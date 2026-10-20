import { ArrowUpRight, FileText } from "lucide-react";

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
