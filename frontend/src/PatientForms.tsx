import { DateField, localDate } from "./DateField";
import { L, tr } from "./i18n";
import { Plus, Users } from "./WorkspaceIcons";
import { useId, useState } from "react";

import type { Patient } from "./domain";
import { Button, Empty, Modal } from "./ui";
export type PatientDestination = "active" | "tracked" | "archive";

export function PatientModal({
  patient,
  close,
  save,
  busy,
  destination,
  onDestination,
  patients = [],
  select,
}: {
  patient: Patient | null;
  close: () => void;
  save: (b: any) => Promise<void>;
  busy: boolean;
  destination?: PatientDestination;
  onDestination?: (value: PatientDestination) => void;
  patients?: Patient[];
  select?: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(patient?.name || ""),
    [birth, setBirth] = useState(patient?.birth_date || ""),
    [note, setNote] = useState(patient?.note || "");
  const existingId = useId();
  const [existingOpen, setExistingOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matches = patients.filter(
    (p) =>
      (destination === "archive"
        ? !p.archived
        : destination === "tracked"
          ? !p.tracked
          : !!p.archived) &&
      p.name.toLocaleLowerCase().includes(normalizedQuery),
  );
  return (
    <Modal
      title={patient ? tr("Редактировать пациента") : tr("Добавить пациента")}
      onClose={close}
      className="patient-modal"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (existingOpen && select) {
            if (selected) void select(selected);
          } else void save({ name, birth_date: birth, note });
        }}
      >
        {!patient && destination && onDestination && (
          <fieldset className="patient-destination">
            <legend>{tr("Добавить в список")}</legend>
            <div>
              {(
                [
                  ["active", "Активные"],
                  ["tracked", "Отслеживание"],
                  ["archive", "Архив"],
                ] as const
              ).map(([value, label]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="patient-destination"
                    value={value}
                    checked={destination === value}
                    disabled={busy}
                    onChange={() => {
                      onDestination(value);
                      setSelected("");
                    }}
                  />
                  <span>{tr(label)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {!patient && select && (
          <div
            className={"patient-existing" + (existingOpen ? " is-open" : "")}
          >
            <button
              type="button"
              className="patient-existing-toggle"
              aria-expanded={existingOpen}
              aria-controls={existingId}
              onClick={() => {
                setExistingOpen((open) => !open);
                setSelected("");
              }}
            >
              <Users size={18} />
              <span>{tr("Выбрать существующего пациента")}</span>
            </button>
            <div
              className="patient-section-reveal"
              inert={!existingOpen}
              aria-hidden={!existingOpen}
              id={existingId}
            >
              <div className="patient-section-inner">
                <div className="patient-existing-content">
                  <p className="patient-picker-hint">
                    {destination === "active"
                      ? tr("Верните пациента из архива в активный список.")
                      : tr(
                          "Найдите пациента и добавьте его в выбранный список.",
                        )}
                  </p>
                  <label className="field">
                    <span>{tr("Поиск пациента")}</span>
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setSelected("");
                      }}
                      placeholder={tr("Фамилия или имя")}
                    />
                  </label>
                  <div
                    className="patient-picker-results"
                    aria-label={tr("Существующие пациенты")}
                  >
                    {matches.slice(0, 50).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={busy}
                        aria-pressed={selected === p.id}
                        onClick={() => setSelected(p.id)}
                      >
                        <span className="patient-picker-radio" />
                        <span>
                          <strong>{p.name}</strong>
                          {p.birth_date && (
                            <small>
                              {p.birth_date.split("-").reverse().join(".")}
                            </small>
                          )}
                        </span>
                      </button>
                    ))}
                    {!matches.length && (
                      <p role="status">
                        {normalizedQuery
                          ? tr("Пациенты не найдены")
                          : destination === "active"
                            ? tr(
                                "В архиве пока нет пациентов для восстановления.",
                              )
                            : destination === "tracked"
                              ? tr(
                                  "Все существующие пациенты уже в отслеживании или картотека пуста.",
                                )
                              : tr(
                                  "Нет пациентов, которых можно добавить в архив.",
                                )}
                      </p>
                    )}
                  </div>
                  {matches.length > 50 && (
                    <p className="patient-picker-hint">
                      {tr("Показаны первые 50. Уточните имя в поиске.")}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
        <div
          className={
            "patient-section-reveal patient-new-reveal" +
            (!existingOpen ? " is-open" : "")
          }
          inert={existingOpen}
          aria-hidden={existingOpen}
        >
          <div className="patient-section-inner">
            <fieldset className="patient-new-fields" disabled={existingOpen}>
              {!patient && destination && (
                <>
                  {select && (
                    <div className="patient-choice-divider">
                      <span>{tr("или")}</span>
                    </div>
                  )}
                  <p className="patient-new-heading">
                    {tr("Записать нового пациента")}
                  </p>
                </>
              )}
              <label className="field">
                <L text="Имя пациента" />
                <input
                  required
                  maxLength={150}
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={tr("Фамилия и имя")}
                />
              </label>
              <DateField
                label={tr("Дата рождения")}
                value={birth}
                onChange={setBirth}
                max={localDate()}
              />
              <label className="field">
                <L text="Примечание" />
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={tr("Необязательные сведения")}
                />
              </label>
            </fieldset>
          </div>
        </div>
        <div className="modal-actions">
          <Button onClick={close} disabled={busy}>
            <L text="Отмена" />
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={busy || (existingOpen ? !selected : !name.trim())}
          >
            {existingOpen
              ? tr("Добавить в список")
              : patient
                ? tr("Сохранить пациента")
                : tr("Создать пациента")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function NewVisitModal({
  patients,
  close,
  addPatient,
  create,
  busy,
}: {
  patients: Patient[];
  close: () => void;
  addPatient: () => void;
  create: (p: string, t: string) => void;
  busy: boolean;
}) {
  const [pid, setPid] = useState(patients[0]?.id || ""),
    [title, setTitle] = useState("Очный приём");
  return (
    <Modal title={tr("Новый приём")} onClose={close}>
      {patients.length ? (
        <form
          className="new-visit-form"
          onSubmit={(e) => {
            e.preventDefault();
            create(pid, title);
          }}
        >
          <label className="field">
            <L text="Пациент" />
            <span className="new-visit-patient-select">
              <select value={pid} onChange={(e) => setPid(e.target.value)}>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </label>
          <label className="field">
            <L text="Название приёма" />
            <input
              maxLength={200}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <button type="button" className="text-button" onClick={addPatient}>
            <Plus size={16} />
            <L text="Добавить нового пациента" />
          </button>

          <div className="modal-actions">
            <Button onClick={close}>
              <L text="Отмена" />
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              <L text="Создать приём" />
            </Button>
          </div>
        </form>
      ) : (
        <Empty icon={Users} title={tr("Сначала добавьте пациента")} text="">
          <div className="button-row">
            <Button variant="primary" onClick={addPatient}>
              <Plus size={16} />
              <L text="Добавить пациента" />
            </Button>
          </div>
        </Empty>
      )}
    </Modal>
  );
}
