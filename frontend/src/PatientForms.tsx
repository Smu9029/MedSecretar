import { L, tr } from "./i18n";
import { Plus, Users } from "./WorkspaceIcons";
import { useState } from "react";

import type { Patient } from "./domain";
import { Button, Empty, Modal } from "./ui";
export function PatientModal({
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
      title={patient ? tr("Редактировать пациента") : tr("Новый пациент")}
      onClose={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save({ name, birth_date: birth, note });
        }}
      >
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
        <label className="field">
          <L text="Дата рождения" />
          <input
            type="date"
            value={birth}
            onChange={(e) => setBirth(e.target.value)}
            max={new Date().toISOString().slice(0, 10)}
          />
        </label>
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

        <div className="modal-actions">
          <Button onClick={close}>
            <L text="Отмена" />
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={busy || !name.trim()}
          >
            <L text="Сохранить пациента" />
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
