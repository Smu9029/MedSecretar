import { useRef, useState } from "react";
import { readPatientFile } from "./patient-import";
import { tr } from "./i18n";

const addressFields = [
  ["region", "Субъект РФ"], ["district", "Район"], ["city", "Населённый пункт"],
  ["street", "Улица"], ["house", "Дом"], ["building", "Корпус"],
  ["apartment", "Квартира"], ["phone", "Телефон"],
] as const;
type AddressKey = typeof addressFields[number][0];
type Address = Partial<Record<AddressKey, string>>;
export type PatientDocDetails = {
  sex?: "" | "male" | "female";
  residence?: Address;
  stay?: Address;
  oms?: string;
  insurer?: string;
  snils?: string;
};

export function PatientDocumentDetails({value, onChange, name, birth}: {
  name: string; birth: string;
  value: PatientDocDetails;
  onChange: (value: PatientDocDetails) => void;
}) {
  const request = useRef(0);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<ReturnType<typeof readPatientFile> & { identity: string }>();
  const identity = JSON.stringify([name, birth, value]);
  async function inspect(selected?: File) {
    const id = ++request.current;
    setPreview(undefined);
    setMessage("");
    if (!selected) return;
    try {
      if (selected.size > 256 * 1024) throw Error("Размер файла превышает 256 КБ");
      const raw = await selected.text();
      if (request.current === id) setPreview({...readPatientFile(raw, name, birth, value), identity});
    } catch (e) {
      if (request.current === id) setMessage(e instanceof SyntaxError ? "Не удалось прочитать JSON" : (e as Error).message);
    }
  }
  return (
    <details className="patient-document-details" onToggle={event => {
      if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: "start" });
    }}>
      <summary>{tr("Данные для автозаполнения бланков")}</summary>
      <details className="patient-import">
        <summary>{tr("Импорт из МИС · FHIR Patient")}</summary>
        <p>Укажите ФИО и дату рождения в карточке. Выберите JSON одного пациента. Заполнить можно только пустые поля.</p>
        <input aria-label="FHIR Patient JSON" type="file" accept=".json,application/json,application/fhir+json"
          onChange={event => { void inspect(event.target.files?.[0]); event.target.value = ""; }} />
        {message && <p role="alert">{message}</p>}
        {preview && preview.identity === identity && <>
          <ul>{preview.changes.map(line => <li key={line}>{line}</li>)}</ul>
          <button type="button" className="button" onClick={() => {
            onChange(preview.details); setPreview(undefined);
            setMessage("Реквизиты перенесены. Проверьте и сохраните карточку.");
          }}>Внести после сверки</button>
        </>}
      </details>
      <label className="field">{tr("Пол по документам")}
        <select value={value.sex || ""} onChange={(e) => onChange({...value, sex: e.target.value as PatientDocDetails["sex"]})}>
          <option value="">{tr("Не указан")}</option><option value="male">{tr("Мужской")}</option>
          <option value="female">{tr("Женский")}</option>
        </select>
      </label>
      {([["residence","Адрес регистрации"],["stay","Адрес пребывания"]] as const).map(([kind,title]) => (
        <fieldset key={kind} aria-label={tr(title)}>
          <legend>{tr(title)}</legend>
          <div className="patient-document-grid">
            {addressFields.map(([key,label]) => <label className="field" key={key}>{tr(label)}
              <input value={value[kind]?.[key] || ""} maxLength={["house","building","apartment","phone"].includes(key) ? 30 : 100}
                type={key === "phone" ? "tel" : "text"}
                onChange={(e) => onChange({...value, [kind]: {...value[kind], [key]:e.target.value}})} />
            </label>)}
          </div>
        </fieldset>
      ))}
      <div className="patient-document-grid">
        {([["oms","Номер полиса ОМС",40],["snils","СНИЛС",20],["insurer","Страховая медицинская организация",160]] as const).map(([key,label,length]) => (
          <label className="field" key={key}>{tr(label)}
            <input maxLength={length} inputMode={key === "insurer" ? undefined : "numeric"}
              value={value[key] || ""} onChange={(e) => onChange({...value,[key]:e.target.value})} />
          </label>
        ))}
      </div>
    </details>
  );
}
