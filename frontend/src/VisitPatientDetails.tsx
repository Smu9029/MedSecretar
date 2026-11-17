import { useEffect, useState } from "react";
import { api } from "./api";
import { DateField, localDate } from "./DateField";
import type { Encounter, Patient } from "./domain";
import { useLanguage } from "./i18n";
import { matchesPatient } from "./patient-search";
import { Button } from "./ui";
import { Users } from "./WorkspaceIcons";

export default function VisitPatientDetails({
  encounter,
  busy,
  action,
  update,
  refresh,
  onDirty,
  close,
}: {
  encounter: Encounter;
  busy: boolean;
  action: (key: string, run: () => Promise<void>) => Promise<void>;
  update: (e: Encounter) => void;
  refresh: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
  close: () => void;
}) {
  const { lang } = useLanguage();
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const p = encounter.patient;
  const [name, setName] = useState(p.provisional ? "" : p.name);
  const [birth, setBirth] = useState(p.birth_date || "");
  const [birthText, setBirthText] = useState(
    (p.birth_date || "").split("-").reverse().join("."),
  );
  const [note, setNote] = useState(p.note || "");
  const [picker, setPicker] = useState(false);
  const [patients, setPatients] = useState<Patient[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [discard, setDiscard] = useState(false);
  const dirty =
    name !== (p.provisional ? "" : p.name) ||
    birthText !== (p.birth_date || "").split("-").reverse().join(".") ||
    note !== (p.note || "");
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  async function loadPatients() {
    if (loading) return;
    setPicker(true);
    setError("");
    setLoading(true);
    try {
      setPatients(await api<Patient[]>("/patients"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  const matches = (patients || []).filter(
    (item) => item.id !== p.id && matchesPatient(item, query),
  );
  return (
    <section
      className="visit-patient-editor"
      aria-label={t("Сведения пациента", "Patient details")}
    >
      <div className="visit-patient-card-heading">
        <h2>{t("Сведения пациента", "Patient details")}</h2>
        <button
          type="button"
          className="text-button"
          disabled={busy}
          aria-expanded={picker}
          onClick={() => (picker ? setPicker(false) : void loadPatients())}
        >
          <Users size={17} />
          {picker
            ? t("Скрыть картотеку", "Hide patients")
            : t("Выбрать из картотеки", "Choose existing patient")}
        </button>
      </div>
      {discard ? (
        <div role="alert">
          <p>
            {t(
              "Закрыть без сохранения сведений?",
              "Discard unsaved patient details?",
            )}
          </p>
          <div className="button-row">
            <Button onClick={() => setDiscard(false)}>
              {t("Продолжить заполнение", "Keep editing")}
            </Button>
            <Button onClick={close}>{t("Не сохранять", "Discard")}</Button>
          </div>
        </div>
      ) : (
        <>
          {picker && (
            <div className="visit-patient-picker">
              <label className="field">
                <span>
                  {t("Имя или дата рождения", "Name or date of birth")}
                </span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              {dirty && (
                <p className="subtle">
                  {t(
                    "Выбор пациента заменит несохранённые сведения в этой форме.",
                    "Choosing a patient replaces the unsaved details in this form.",
                  )}
                </p>
              )}
              {loading && (
                <p role="status">
                  {t("Загружаем картотеку…", "Loading patients…")}
                </p>
              )}
              {error && (
                <p role="alert">
                  {error}
                  <Button onClick={() => void loadPatients()}>
                    {t("Повторить", "Retry")}
                  </Button>
                </p>
              )}
              {!loading && !error && patients && (
                <div className="patient-picker-results">
                  {matches.slice(0, 50).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        void action("visitPatient", async () => {
                          const result = await api<Encounter>(
                            `/encounters/${encounter.id}/patient`,
                            "PUT",
                            { patient_id: item.id },
                          );
                          update(result);
                          onDirty(false);
                          close();
                          await refresh();
                        });
                      }}
                    >
                      <span>
                        <strong>{item.name}</strong>
                        <small>
                          {item.birth_date
                            ? item.birth_date.split("-").reverse().join(".")
                            : t(
                                "Дата рождения не указана",
                                "Birth date not set",
                              )}
                          {item.archived ? t(" · Архив", " · Archived") : ""}
                        </small>
                      </span>
                    </button>
                  ))}
                  {!matches.length && (
                    <p role="status">
                      {query.trim()
                        ? t("Пациенты не найдены", "No patients found")
                        : t(
                            "В картотеке пока нет других пациентов",
                            "No other patients yet",
                          )}
                    </p>
                  )}
                  {matches.length > 50 && (
                    <p>
                      {t(
                        "Уточните поиск: показаны первые 50.",
                        "Refine your search: showing the first 50.",
                      )}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (busy || !name.trim()) return;
              void action("savePatient", async () => {
                await api(`/patients/${p.id}`, "PUT", {
                  name: name.trim(),
                  birth_date: birth,
                  note,
                });
                update(await api<Encounter>(`/encounters/${encounter.id}`));
                onDirty(false);
                close();
                await refresh();
              });
            }}
          >
            <fieldset className="visit-patient-fields" disabled={busy}>
              <label className="field">
                <span>{t("Имя пациента", "Patient name")}</span>
                <input
                  required
                  maxLength={150}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("Фамилия, имя, отчество", "Full name")}
                />
              </label>
              <DateField
                label={t("Дата рождения", "Date of birth")}
                value={birth}
                onChange={setBirth}
                inputText={birthText}
                onInputText={setBirthText}
                max={localDate()}
              />
              <label className="field visit-patient-note">
                <span>{t("Информация о пациенте", "Patient information")}</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            </fieldset>
            <div className="modal-actions">
              <Button
                disabled={busy}
                onClick={() => (dirty ? setDiscard(true) : close())}
              >
                {t("Закрыть", "Close")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !name.trim()}
              >
                {t("Сохранить сведения", "Save details")}
              </Button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
