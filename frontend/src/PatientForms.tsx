import { BookOpen, FileText, Plus, ShieldCheck, Users } from "lucide-react";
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
export function NewVisitModal({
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
