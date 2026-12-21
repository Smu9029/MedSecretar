import type { PatientDocDetails } from "./PatientDocumentDetails";

type Item = Record<string, unknown>;
function entries(items: unknown): Item[] {
  if (items === undefined) return [];
  if (!Array.isArray(items) || items.some(v => !v || typeof v !== "object" || Array.isArray(v)))
    throw Error("Некорректная структура файла FHIR");
  return items;
}
function text(value: unknown, limit = 100) {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > limit || /[\u0000-\u001f]/.test(value))
    throw Error("Проверьте длину и формат значений в файле");
  return value.trim();
}
const normalized = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
function only(items: Item[]) {
  return items.length === 1 ? items[0] : undefined;
}

// One local R4 Patient. Ignore references, unknown codes and ambiguous alternatives.
export function readPatientFile(raw: string, name: string, birth: string, current: PatientDocDetails) {
  const patient = JSON.parse(raw.replace(/^\uFEFF/, ""));
  if (patient?.resourceType !== "Patient" || patient.active === false || patient.deceasedBoolean || patient.deceasedDateTime)
    throw Error("Выберите отдельный JSON-файл действующей карточки FHIR Patient");
  const names = entries(patient.name).filter(n => n.use === "official" || !n.use);
  const official = only(names.filter(n => n.use === "official")) ?? only(names);
  const given = official?.given;
  const fullName = official?.family && Array.isArray(given)
    ? [text(official.family), ...given.map(v => text(v))].join(" ")
    : text(official?.text, 150);
  if (!name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(birth) || birth !== patient.birthDate
      || normalized(fullName) !== normalized(name))
    throw Error("ФИО и дата рождения должны совпадать с открытой карточкой");
  const details: PatientDocDetails = { ...current };
  const changes: string[] = [];
  function add<K extends "sex" | "oms" | "snils">(key: K, value: PatientDocDetails[K], label: string) {
    if (!value || current[key]) return;
    details[key] = value;
    changes.push(label + " · " + (value === "female" ? "Женский" : value === "male" ? "Мужской" : value));
  }
  if (patient.gender === "male" || patient.gender === "female") {
    if (current.sex && current.sex !== patient.gender) throw Error("Пол в карточке и файле различается");
    add("sex", patient.gender, "Пол");
  }
  const ids = entries(patient.identifier).filter(i => i.use !== "old" && !i.period);
  for (const key of ["oms","snils"] as const) {
    const matches = ids.filter(i => {
      const label = normalized(text((i.type as Item | undefined)?.text));
      return key === "oms" ? ["полис омс","омс","номер полиса омс"].includes(label) : label === "снилс";
    });
    if (!matches.length) continue;
    const digits = text(only(matches)?.value, 40).replace(/[- ]/g, "");
    if (!(key === "oms" ? /^\d{16}$/ : /^\d{11}$/).test(digits))
      throw Error("Неоднозначный или неверный номер ОМС или СНИЛС");
    if (current[key] && current[key]?.replace(/[- ]/g, "") !== digits)
      throw Error("Идентификаторы пациента различаются. Сверьте документы");
    add(key, digits, key === "oms" ? "ОМС" : "СНИЛС");
  }
  const phone = only(entries(patient.telecom).filter(t => t.system === "phone" &&
    (!t.use || ["home","mobile"].includes(String(t.use))) && !t.period));
  const number = text(phone?.value, 30);
  if (number && !current.residence?.phone && /^[+\d ()-]+$/.test(number)) {
    details.residence = { ...current.residence, phone: number };
    changes.push("Телефон · " + number);
  }
  if (!changes.length) throw Error("Нет новых однозначных реквизитов для переноса");
  return { details, changes };
}
