import { api } from "./api";
import { DateField, localDate } from "./DateField";
import { L, tr } from "./i18n";
import { Users } from "./WorkspaceIcons";
import { matchesPatient } from "./patient-search";
import { useEffect, useId, useRef, useState } from "react";

import { PatientDocumentDetails, type PatientDocDetails } from "./PatientDocumentDetails";
import type { Patient } from "./domain";
import { Button, Modal } from "./ui";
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
  const [savedDetails, setSavedDetails] = useState<PatientDocDetails | undefined>(patient ? patient.document_details : {});
  const [details, setDetails] = useState<PatientDocDetails>(patient?.document_details || {});
  const [detailsError, setDetailsError] = useState("");
  useEffect(() => {
    if (!patient?.id || patient.document_details) return;
    let live = true;
    api<PatientDocDetails>(`/patients/${patient.id}/document-details`)
      .then(data => { if (live) { setSavedDetails(data); setDetails(data); } })
      .catch(error => { if (live) setDetailsError(String(error.message || error)); });
    return () => { live = false; };
  }, [patient?.id, patient?.document_details]);
  const [birthText, setBirthText] = useState(
    (patient?.birth_date || "").split("-").reverse().join("."),
  );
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
          : !!p.archived) && matchesPatient(p, normalizedQuery),
  );
  const [confirmClose, setConfirmClose] = useState(false);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const dirty =
    name !== (patient?.name || "") ||
    birth !== (patient?.birth_date || "") ||
    birthText !== (patient?.birth_date || "").split("-").reverse().join(".") ||
    note !== (patient?.note || "") ||
    JSON.stringify(details) !== JSON.stringify(savedDetails || {}) ||
    !!selected;
  function requestClose() {
    if (busy) return;
    if (confirmClose) setConfirmClose(false);
    else if (dirty) setConfirmClose(true);
    else close();
  }
  const lastField = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (confirmClose) keepEditing.current?.focus();
    else lastField.current?.focus();
  }, [confirmClose]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return (
    <Modal
      title={patient ? tr("Редактировать пациента") : tr("Добавить пациента")}
      onClose={requestClose}
      className="patient-modal"
      dismissDisabled={busy}
    >
      {confirmClose && (
        <section
          key="patient-unsaved"
          className="patient-unsaved"
          role="alert"
          aria-label={tr("Несохранённые изменения")}
        >
          <h3>{tr("Закрыть без сохранения?")}</h3>
          <p>{tr("Введённые данные пациента будут потеряны.")}</p>
          <div className="modal-actions">
            <button
              ref={keepEditing}
              type="button"
              className="button primary"
              onClick={() => setConfirmClose(false)}
            >
              {tr("Продолжить заполнение")}
            </button>
            <Button onClick={close}>{tr("Не сохранять")}</Button>
          </div>
        </section>
      )}
      <form
        key="patient-form"
        onFocus={(event) => {
          if (event.target.matches("input,textarea,select,summary")) lastField.current = event.target;
        }}
        hidden={confirmClose}
        inert={confirmClose}
        onSubmit={(e) => {
          e.preventDefault();
          if (existingOpen && select) {
            if (selected) void select(selected);
          } else void save({ name, birth_date: birth, note, ...(savedDetails ? { document_details: details } : {}) });
        }}
      >
        <div className="patient-form-scroll">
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
                      placeholder={tr("Имя или дата рождения: 12.03.1995")}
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
                  data-initial-focus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={tr("Фамилия и имя")}
                />
              </label>
              <DateField
                label={tr("Дата рождения")}
                value={birth}
                onChange={setBirth}
                inputText={birthText}
                onInputText={setBirthText}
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
              {savedDetails && <PatientDocumentDetails name={name} birth={birth} value={details} onChange={setDetails} />}
              {detailsError && <p role="alert">{detailsError}</p>}
            </fieldset>
          </div>
        </div>
        </div>
        <div className="modal-actions">
          <Button onClick={requestClose} disabled={busy}>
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
