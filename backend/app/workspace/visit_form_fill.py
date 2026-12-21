"""Conservative mappings for visit-derived document drafts."""
import re
from collections import Counter
from datetime import date

from ..extraction import rule_extract
from .visit_bindings import CATALOG_FIELDS, SIGNER_FIELDS, WRITING_LINES, REVIEW_GROUPS

CLINICAL_FIELDS = {
    "complaints": "complaints", "duration": "duration", "history": "anamnesis",
    "allergies": None, "medications": "medications", "research": None,
    "temperature": "temperature",
}

# Match exact, unambiguous captions only. Catalog overlays with OCR-combined
# labels, continuation lines or labels for relatives must remain manual.
LABELS = {
    "patient.full_name": ("фио пациента", "фамилия имя отчество пациента", "фамилия имя и отчество пациента", "фамилия имя отчество ребенка", "фамилия имя и отчество ребенка"),
    "patient.birth_date": ("дата рождения", "дата рождения пациента"),
    "patient.birth_day": ("день рождения",),
    "patient.birth_month": ("месяц рождения",),
    "patient.birth_year": ("год рождения",),
    "visit.date": ("дата приема", "дата обращения"),
    "doctor.position": ("должность врача", "должность медицинского работника"),
    "doctor.name": ("фио врача", "фамилия имя отчество врача", "фамилия имя и отчество врача"),
    "clinic.name": ("медицинская организация", "наименование медицинской организации"),
    "complaints": ("жалобы", "жалобы пациента", "жалобы гражданина на состояние своего здоровья"),
    "duration": ("длительность симптомов",),
    "history": ("анамнез", "анамнез заболевания", "анамнез заболевания жизни"),
    "allergies": ("аллергии", "аллергии и аллергические реакции", "аллергологический анамнез"),
    "medications": ("принимаемые лекарства", "принимаемые препараты", "текущие лекарства"),
    "research": ("результаты исследований", "результаты обследования"),
    "temperature": ("температура тела", "температура"),
}
# Exact captions on curated layouts. Keep residence, temporary stay, clinic
# address and insurer as separate sources; never infer identifiers from speech.
LABELS.update({
    "patient.surname": ("фамилия", "фамилия пациента"),
    "patient.given": ("имя", "имя пациента", "имя пациента без фамилии", "имя отдельно от фамилии и отчества"),
    "patient.middle": ("отчество", "отчество пациента", "отчество пациента при наличии"),
    "clinic.address": ("адрес медицинской организации",),
    "clinic.contact": (
        "медицинская организация наименование и адрес",
        "наименование и адрес медицинской организации", "медицинская организация и ее адрес", "название и адрес медицинской организации",
    ),
    "clinic.contact_ogrn": ("медицинская организация наименование адрес и регистрационный номер",),
    "clinic.ogrn": ("огрн огрнип", "огрн или огрнип", "огрн или огрнип медицинской организации"),
    "patient.sex_code": ("пол мужской 1 женский 2",),
    "patient.sex_word": ("пол ребенка", "пол работника", "пол пациента", "пол",),
    "patient.oms": ("полис омс", "полис омс номер", "номер полиса омс"),
    "patient.insurer": ("страховая медицинская организация", "полис омс кем выдан"),
    "patient.snils": ("снилс",),
    "patient.phone": ("телефон пациента",),
    "patient.address": ("адрес проживания", "адрес регистрации по месту жительства"),
})
ADDRESS_PARTS = {
    "region":"субъект рф", "district":"район", "city":"населенный пункт",
    "street":"улица", "house":"дом", "building":"строение или корпус",
    "apartment":"квартира", "phone":"телефон",
}
RESIDENCE_ALIASES = ("", "район проживания", "населенный пункт проживания", "улица проживания",
                     "дом по месту проживания", "", "квартира по месту проживания", "телефон по месту жительства")
STAY_ALIASES = ("", "район пребывания", "населенный пункт пребывания", "улица пребывания",
                "дом по месту пребывания", "", "квартира по месту пребывания", "телефон по месту пребывания")
for key, caption in ADDRESS_PARTS.items():
    i = tuple(ADDRESS_PARTS).index(key)
    for part, title, aliases in (("residence","жительства",RESIDENCE_ALIASES),("stay","пребывания",STAY_ALIASES)):
        LABELS[f"patient.{part}.{key}"] = tuple(filter(None, (f"регистрация по месту {title} {caption}", aliases[i])))

# These legacy semantic tags predate the dotted keys.
SEMANTIC_ALIASES = {"clinic_name": "clinic.name", "patient_birth_date": "patient.birth_date", "patient_address": "patient.address"}
MONTHS = (
    "января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря",
)
BY_LABEL = {label: key for key, labels in LABELS.items() for label in labels}

# Verified writing lines within the named patient and clinical sections.
# For a history label leaving only a few characters on its line, use the
# first full-width line directly below it. Never fill a return slip.
PINNED_FIELDS = {
    "070-2025": {
        "auto_p0_549_661": "patient.full_name",
        "cur_p0_195_486": "patient.birth_day",
        "auto_p0_324_681": "patient.birth_month_word",
        "cur_p0_322_487": "patient.birth_year_20",
    },
    "057-2025": {
        "auto_p0_540_794": "patient.full_name",
        "auto_p0_270_839": "patient.birth_day",
        "auto_p0_325_839": "patient.birth_month",
        "auto_p0_450_839": "patient.birth_year",
    },
    "072-2025": {
        "auto_p0_548_654": "patient.full_name",
        "cur_p0_195_483": "patient.birth_day",
        "auto_p0_322_675": "patient.birth_month_word",
        "cur_p0_305_483": "patient.birth_year",
        "auto_p1_181_126": "complaints",
        "auto_p1_106_195": "history",
        "cur_p1_169_190": "research",
    },
    "076-2025": {
        "auto_p0_538_666": "patient.full_name",
        "cur_p0_196_491": "patient.birth_day",
        "auto_p0_324_686": "patient.birth_month_word",
        "cur_p0_322_491": "patient.birth_year_20",
        "auto_p1_181_129": "complaints",
        "auto_p1_106_198": "history",
        "auto_p1_106_287": "allergies",  # Full writing line under the allergy label.
        "cur_p1_169_370": "research",
    },
    "025-2025": {
        "cur_p0_393_437": "patient.full_name",
        "cur_p0_185_452": "patient.birth_day",
        "cur_p0_214_452": "patient.birth_month_word",
        "auto_p0_416_632": "patient.birth_year",
        "auto_p1_188_977": "complaints",
        "auto_p1_372_1046": "history",
        "cur_p1_450_616": "allergies",
    },
    "025-1-2025": {
        "cur_p0_176_422": "patient.birth_day",
        "auto_p0_288_590": "patient.birth_month_word",
        "cur_p0_291_422": "patient.birth_year",
    },
    "legacy-027": {"auto_p0_193_469": "patient.full_name"},
}

for form, extra in CATALOG_FIELDS.items():
    PINNED_FIELDS.setdefault(form, {}).update(extra)

SEX_LABELS = {
    "Пол: мужской": "patient.male", "Пол: женский": "patient.female",
    "Мужской пол": "patient.male", "Женский пол": "patient.female",
    "8.1. Мужской": "patient.male", "8.2. Женский": "patient.female",
    "Мужской": "patient.male", "Женский": "patient.female",
}


def sex_key(field):
    if field["kind"] in {"checkbox", "underline"}:
        return SEX_LABELS.get(field["label"])


def sex_option(field):
    return bool(sex_key(field) or (field["kind"] == "checkbox" and (
        field["label"] == "Пол: неизвестен" or field["label"].startswith(("Отметка: жен,", "Отметка: муж.")))))


def patient_values(known, details, parsed, visit):
    # Name order in older records is free text. Treat components as suggestions.
    words = (known.get("patient.full_name") or "").split()
    if len(words) in (2, 3) and all(re.fullmatch(r"[^\W\d_]+(?:[-’'][^\W\d_]+)*", w) for w in words):
        known.update(zip(("patient.surname", "patient.given", "patient.middle"), words))
        known["patient.initials"] = words[0] + " " + "".join(w[0].upper() + "." for w in words[1:])
    sex = details.get("sex")
    if sex in ("male", "female"):
        known["patient." + sex] = True
        known["patient.sex_letter"] = "М" if sex == "male" else "Ж"
    digits = re.sub(r"[ -]", "", details.get("snils", ""))
    if re.fullmatch("[0-9]{11}", digits):
        for i in range(4):
            known[f"patient.snils{i+1}"] = digits[i*3:i*3+3]
    address = details.get("residence") or {}
    if address.get("house"):
        known["patient.residence.house_unit"] = address["house"] + (
            " корп. " + address["building"] if address.get("building") else "")
    if parsed:
        known["patient.birth_month_year"] = f"{MONTHS[parsed.month-1]} {parsed.year}"
        known["patient.birth_slash"] = parsed.strftime("%d/%m/%Y")
        today = date.fromisoformat(visit["date"][:10])
        if today >= parsed:
            years = today.year - parsed.year - ((today.month, today.day) < (parsed.month, parsed.day))
            months = 12*(today.year-parsed.year) + today.month-parsed.month - (today.day < parsed.day)
            known["patient.years"] = str(years)
            if years >= 18:
                known["patient.reporting_years"] = str(today.year - parsed.year)
            known["patient.age"] = str(years) if years else f"{months} мес."
            if years < 18:
                return years


def wrap_lines(text, lines, fits):
    """Use whole words, leave no partial result if the last line overflows."""
    words = text.split()
    if " ".join(words) != text:
        return
    result = {}
    start = 0
    for line in lines:
        lo, hi = start, min(len(words), start + line["max_length"])
        while lo < hi:
            mid = (lo + hi + 1) // 2
            chunk = " ".join(words[start:mid])
            if len(chunk) <= line["max_length"] and fits(line, chunk):
                lo = mid
            else:
                hi = mid - 1
        if lo == start:
            return
        result[line["id"]] = " ".join(words[start:lo])
        if lo == len(words):
            return result
        start = lo


def bindings(template, age, signer):
    form = template["form_id"]
    pinned = dict(PINNED_FIELDS.get(form, {}))
    if form in SIGNER_FIELDS:
        # Without a role even seemingly obvious labels can refer to another person.
        for f in template["fields"]:
            if (field_key(f) or "").startswith("patient."):
                pinned[f["id"]] = None
        pinned.update(SIGNER_FIELDS[form].get(signer, {}))
    if form == "legacy-026":
        # A check-up row needs explicit confirmation of the episode as well as age.
        row = {7:"auto_p7_360_470", 10:"auto_p8_342_1364", 12:"auto_p10_342_321",
               14:"auto_p11_342_564", 15:"auto_p11_342_564", 16:"auto_p12_342_1507",
               17:"auto_p14_342_350"}.get(age)
        if row:
            pinned[row] = "complaints"
    if form == "research-20261114-child-check-05762b88" and age is not None:
        pinned["auto_p2_282_450" if age < 5 else "auto_p2_282_1260"] = "complaints"
    return pinned


def sensitive_key(key):
    return bool(key and (
        key in {"patient.oms", "patient.insurer", "patient.snils", "patient.phone", "patient.address", "patient.sex_code", "patient.sex_word"}
        or key.startswith(("patient.residence.", "patient.stay.", "patient.snils"))
        or key in {"patient.surname", "patient.given", "patient.middle", "patient.initials",
                   "patient.male", "patient.female", "patient.sex_letter", "patient.age", "patient.years", "patient.reporting_years"}
    ))


def sensitive_field(field):
    if sex_option(field) or sensitive_key(field_key(field)):
        return True
    label=field["label"].lower().replace("ё","е")
    return bool(re.search(
        r"снилс|полис|страховой номер|паспорт|удостоверяющ|инн пациента|документ.{0,30}серия|"
        r"адрес|мест[оуе] (?:проживания|жительства|пребывания)|телефон|e.?mail|почта",
        label
    )) and not any(x in label for x in ("медицинская организация", "адрес клиники", "адрес медицинской организации"))


def field_key(field):
    if field["kind"] in ("protected", "checkbox", "underline"):
        return None
    key = field.get("semantic_key")
    if key:
        key = SEMANTIC_ALIASES.get(key, key)
        return key if key in LABELS else None
    label = re.sub(r"^\s*\d+(?:\.\d+)*[.)]\s*", "", field["label"].lower())
    return BY_LABEL.get(" ".join(re.findall(r"[\w]+", label.replace("ё", "е"))))

# Patient statements that can be shown verbatim as evidence even without a model.
# Do not extract from questions, hypothetical statements, or statements about relatives.
EXPLICIT_REPORTS = {
    "allergies": re.compile(r"(?:у меня |моя )аллергия на [^.!?;]{2,130}", re.I),
    "history": re.compile(r"(?:(?:ранее|раньше) я (?:болел[аи]?|перен[её]с(?:ла)?|лечил(?:ся|ась))|в анамнезе) [^.!?;]{2,180}", re.I),
    "medications": re.compile(r"^(?:я )?(?:сейчас |регулярно |иногда )?(?:принимаю|принимал[аи]?) [^!?;]{2,150}?(?=[.!;]?$)", re.I),
    "research": re.compile(r"(?:(?:в мо[её]м|в моих) анализ(?:е|ах) |результат (?:моего )?(?:анализа|исследования|обследования)[: ]+)[^.!?;]{2,160}", re.I),
}
REPORT_EXCLUSIONS = re.compile(
    r"\b(?:не|нет|без|возможно|наверное|если|но|или|кажется|мам\w*|матер\w*|пап\w*|отц\w*|родствен\w*)\b", re.I)


def exact_patient_reports(visit):
    reports = {key: [] for key in EXPLICIT_REPORTS}
    for turn in (visit.get("transcript") or [])[-120:]:
        if (turn.get("speaker") or "").strip().casefold() not in ("пациент", "patient"):
            continue
        for sentence in re.split(r"(?<=[.!?;])\s+|\n", turn["text"]):
            if "?" in sentence or REPORT_EXCLUSIONS.search(sentence):
                continue
            for key, pattern in EXPLICIT_REPORTS.items():
                match = pattern.search(sentence)
                if match:
                    reports[key].append(match.group(0).strip())
    return reports


def pending_clinical(visit):
    """Return traceable candidates, never a diagnosis or prescription."""
    recent, size = [], 0
    for turn in reversed(visit.get("transcript") or []):
        line = f"{turn.get('speaker') or 'Неизвестно'}: {turn['text']}"
        if size + len(line) + 1 > 30000:
            break
        recent.append(line)
        size += len(line) + 1
    draft = rule_extract("\n".join(reversed(recent)))
    reports = exact_patient_reports(visit)
    candidates = {}
    for key, fact_key in CLINICAL_FIELDS.items():
        field = (visit.get("card") or {}).get(key, {})
        value = (field.get("value") or "").strip()
        status = field.get("status")
        if value and status == "confirmed":
            continue
        if value and status == "manual":
            candidates[key] = dict(value=value, evidence=["Введено в карточке приёма и ещё не подтверждено."])
            continue
        # Do not choose a side if the record explicitly reports a conflict.
        if status == "conflict" or (value and status == "mock"):
            continue
        matches = [fact for fact in getattr(draft, fact_key, []) if fact.speaker != "doctor"] if fact_key else []
        # Keep the new classes verbatim. These are never committed as clinical data.
        quoted = reports.get(key, [])
        if key == "medications":
            # A medication name alone may refer to an allergy or a doctor's question.
            matches = []
        values = list(dict.fromkeys([*(f.value for f in matches), *quoted]))
        sources = list(dict.fromkeys([*(f.source for f in matches), *quoted]))[:12]
        if values and sources:
            candidates[key] = dict(value="; ".join(values), evidence=sources)
    return candidates

def seeded_values(template, visit, patient, profile, protected, fits, signer=None, locked=frozenset()):
    birth = "" if patient.get("provisional") else patient.get("birth_date") or ""
    try:
        # Validate before deriving individual components, including leap days.
        parsed = date.fromisoformat(birth) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", birth) else None
    except ValueError:
        parsed = None
    birth = parsed.isoformat() if parsed else ""
    # A provisional placeholder is not the patient's name.
    known = {
        "patient.full_name": "" if patient.get("provisional") else patient.get("name"),
        "patient.birth_date": birth,
        "patient.birth_day": birth[8:10],
        "patient.birth_month": birth[5:7],
        "patient.birth_year": birth[:4],
        "patient.birth_month_word": MONTHS[parsed.month - 1] if parsed else "",
        # Some printed blanks already contain “20”. Do not print a false
        # century for older patients or print a second “20” on top of it.
        "patient.birth_year_20": birth[2:4] if birth.startswith("20") else "",
        "visit.date": visit["date"][:10],
        "doctor.name": profile.get("doctor_name"),
        "doctor.position": profile.get("position"),
        "clinic.name": profile.get("clinic_name"),
    }
    details = {} if patient.get("provisional") else patient.get("document_details") or {}
    residence = details.get("residence") or {}
    sex = details.get("sex")
    contact = ", ".join(filter(None, (profile.get("clinic_name"), profile.get("clinic_address"))))
    ogrn = profile.get("clinic_ogrn")
    known.update({
        "clinic.contact": contact,
        "clinic.address": profile.get("clinic_address") or "",
        "clinic.contact_ogrn": ", ".join(filter(None, (contact, f"ОГРН {ogrn}" if ogrn else ""))),
        "clinic.ogrn": ogrn,
        "patient.sex_code": {"male": "1", "female": "2"}.get(sex),
        "patient.sex_word": {"male": "мужской", "female": "женский"}.get(sex),
        "patient.oms": details.get("oms"),
        "patient.insurer": details.get("insurer"),
        "patient.snils": details.get("snils"),
        "patient.phone": residence.get("phone"),
        "patient.address": ", ".join(
            prefix + residence[key] for key, prefix in (
                ("region",""), ("district","р-н "), ("city",""), ("street",""),
                ("house","д. "), ("building","корп. "), ("apartment","кв. "),
            ) if residence.get(key)
        ),
    })
    for scope in ("residence", "stay"):
        for key in ADDRESS_PARTS:
            known[f"patient.{scope}.{key}"] = (details.get(scope) or {}).get(key)
    clinical = pending_clinical(visit)
    card = visit.get("card") or {}
    for key in CLINICAL_FIELDS:
        f = card.get(key, {})
        if f.get("status") == "confirmed":
            known[key] = (f.get("value") or "").strip()
    age = patient_values(known, details, parsed, visit)
    form = template["form_id"]
    summary = {"complaints":"Жалобы", "duration":"Длительность", "temperature":"Температура",
               "history":"Анамнез", "allergies":"Аллергии", "medications":"Препараты", "research":"Исследования"}
    known["clinical_summary"] = ". ".join(f"{title}: {known[k]}" for k,title in summary.items() if known.get(k))
    if form in {"local-us-557n", "local-endo-ref-206n"} and clinical:
        # Keep the entire mixed summary pending, with verbatim evidence.
        pieces = [f"{label}: {known.get(k) or clinical[k]['value']}" for k,label in summary.items()
                  if known.get(k) or k in clinical]
        clinical["clinical_summary"] = dict(value=". ".join(pieces), evidence=[
            source for item in clinical.values() for source in item["evidence"]
        ][:12])
        known.pop("clinical_summary")
    pinned = bindings(template, age, signer)
    fields = [(f, pinned.get(f["id"], sex_key(f) or field_key(f))) for f in template["fields"] if not protected(f)]
    by_id = {f["id"]: f for f, _ in fields}
    groups = {g[0]: g for g in WRITING_LINES.get(form, [])}
    key_counts = Counter(key for _, key in fields)
    values, proposals, provenance = {}, {}, {}
    for field, key in fields:
        identity = field["id"]
        if not key or identity in locked:
            continue
        if not (identity in pinned or field.get("semantic_key")) and key_counts[key] != 1:
            continue
        candidate = clinical.get(key)
        value = known.get(key) or (candidate or {}).get("value")
        if not value:
            continue
        kind = field["kind"]
        date_fields = ("patient.birth_date", "visit.date")
        if kind == "date" and key not in date_fields:
            continue
        if key in date_fields and kind != "date":
            value = ".".join(value.split("-")[::-1])
        if key == "temperature" and kind == "number":
            value = value.removesuffix(" °C")
        if kind == "number" and not re.fullmatch(r"-?\d+(?:[.,]\d+)?", value):
            continue
        toggle = kind in ("checkbox", "underline")
        if toggle != isinstance(value, bool):
            continue
        if not toggle and any(ord(c) < 32 and c not in "\n\t" for c in value):
            continue
        private = sensitive_key(key) or (form in SIGNER_FIELDS and key.startswith("patient."))
        review = (form == "legacy-026" and key == "complaints") or key == "clinical_summary" or (form in {"free-findings-286n","free-conclusion-286n","path-referral-014","radiology-359n"} and key in CLINICAL_FIELDS)
        too_long = not toggle and (len(value) > field["max_length"] or not fits(field, value))
        if too_long and not candidate and key in CLINICAL_FIELDS and identity in groups:
            group = groups[identity]
            if all(i in by_id and i not in locked for i in group):
                chunks = wrap_lines(value, [by_id[i] for i in group], fits)
                if chunks:
                    values.update(chunks)
                    for i in chunks:
                        provenance[i] = {"source":"visit_confirmed", "line_group":identity}
                    continue
        if private or candidate or too_long or review:
            if private:
                evidence = ["Локальная карта пациента. Сверьте с документом или данными МИС. Источник МИС не подключён."]
                if key in ("patient.surname", "patient.given", "patient.middle", "patient.initials"):
                    evidence.append("Проверьте порядок ФИО: " + known["patient.full_name"])
            elif candidate:
                evidence = list(candidate["evidence"])
            else:
                evidence = ["Проверьте применимость данных к этому разделу бланка."]
            if form == "legacy-026" and key == "complaints":
                evidence.append("Сверьте возраст и этап профилактического осмотра.")
            if too_long:
                evidence.append("Не помещается целиком. Сократите текст вручную.")
            proposals[identity] = dict(
                field_id=identity, value=value, evidence=evidence, confidence=0.5,
                model_id="patient_record_review" if private else "visit_review",
                input_version=visit["input_version"], requires_shortening=too_long,
            )
            if too_long and len(value) > field["max_length"]:
                proposals[identity].update(value="", source_text=value)
        else:
            values[identity] = value
            provenance[identity] = {"source":"visit_confirmed" if key in CLINICAL_FIELDS else "visit_record"}
    for group in REVIEW_GROUPS.get(form, []):
        first = proposals.get(group[0])
        if not first or any(i not in by_id or i in locked for i in group):
            for i in group:
                proposals.pop(i, None)
            continue
        if first["requires_shortening"] and first["model_id"] == "patient_record_review" and form != "088-2022":
            chunks = wrap_lines(known["patient.address"], [by_id[i] for i in group], fits)
            if chunks:
                for i,chunk in chunks.items():
                    proposals[i] = dict(first, field_id=i, value=chunk, requires_shortening=False,
                                        evidence=first["evidence"][:1])
                    proposals[i].pop("source_text", None)
        if all(i in proposals for i in group):
            for i in group:
                proposals[i]["review_group"] = group
                proposals[i]["evidence"] = [*proposals[i]["evidence"], "Все части реквизита проверяются вместе."]
    return values, proposals, provenance
