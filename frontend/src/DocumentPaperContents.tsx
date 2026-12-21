import { documentNotes } from "./document-notes";
import { date, FIELD_LABELS, TEMPLATES, type Doc } from "./domain";

export function DocumentPaperContents({ doc }: { doc: Doc }) {
  const s = doc.snapshot;
  const en = s.language === "en";
  const rows: [string, string, boolean?][] = [
    [en ? "Patient" : "Пациент", s.patient.name],
    [
      en ? "Date of birth" : "Дата рождения",
      s.patient.birth_date
        ? s.patient.birth_date.split("-").reverse().join(".")
        : "—",
    ],
    [en ? "Visit date" : "Дата приёма", date(s.date, en ? "en-GB" : "ru-RU")],
    [en ? "Doctor" : "Врач", s.profile.doctor_name],
    [en ? "Clinic" : "Клиника", s.profile.clinic_name],
  ];
  for (const [key, ru, eng] of [
    ["specialty", "Специальность", "Specialty"],
    ["position", "Должность", "Position"],
    ["clinic_address", "Адрес клиники", "Clinic address"],
  ])
    if (s.profile[key]) rows.push([en ? eng : ru, s.profile[key]]);
  if (doc.type === "protocol")
    Object.entries(FIELD_LABELS).forEach(([k, labels]) =>
      rows.push([
        labels[en ? 1 : 0],
        s.fields[k]?.value || (en ? "Not specified" : "Не указано"),
        s.fields[k]?.status === "proposed",
      ]),
    );
  if (doc.type === "referral")
    rows.push(
      [en ? "Requested test" : "Исследование", s.study || "—"],
      [en ? "Reason" : "Основание", s.reason || "—"],
    );
  if (doc.type === "attendance")
    rows.push([
      en ? "Statement" : "Содержание",
      en
        ? s.statement ||
          "The patient attended the consultation on the date above."
        : s.statement || "Пациент посетил приём в указанную дату.",
    ]);
  if (s.profile.signature_text)
    rows.push([
      en ? "Signature line" : "Строка подписи",
      s.profile.signature_text,
    ]);
  if (s.notes)
    rows.push([
      en ? "Doctor’s notes" : "Заметки врача",
      documentNotes(s.notes),
    ]);
  return (
    <>
      <div className="paper-disclaimer">
        {en
          ? "EDUCATIONAL SAMPLE · NOT AN OFFICIAL DOCUMENT"
          : "УЧЕБНЫЙ ОБРАЗЕЦ · НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ"}
      </div>
      <h1>{TEMPLATES[doc.type][en ? 1 : 0]}</h1>
      {rows.map(([label, value, uncertain], i) => (
        <div className={i < 4 ? "paper-field paper-field-meta" : "paper-field"} key={i}>
          <strong>{label}</strong>
          <p className={uncertain ? "inline-doc-uncertain" : undefined}>
            {value}
            {uncertain && (
              <span className="inline-doc-question" title={en ? "Verify against the conversation" : "Сверьте с разговором"}
                aria-label={en ? "Please verify" : "Проверьте значение"}>?</span>
            )}
          </p>
        </div>
      ))}
      <div className="paper-sign">
        {en ? "Signature" : "Подпись"}: ____________________
      </div>
      <footer>
        {en ? "Priem · " : "Приём · "}
        {s.version_label}
      </footer>
    </>
  );
}
