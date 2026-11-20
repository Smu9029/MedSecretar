"""Version-aware links between patient visits and reviewed clinical records."""
import hashlib
import json
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import main as engine
from .asr import utf16_offset
from .models import EncounterCreate
from .workspace import main as workspace

router = APIRouter(prefix="/workspace/api", dependencies=[Depends(workspace.require_user)])


def init_links():
    with workspace.db() as db:
        db.execute("CREATE TABLE IF NOT EXISTS medical_history(workspace_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE, record_id INTEGER PRIMARY KEY)")
        db.execute("CREATE TABLE IF NOT EXISTS medical_links(workspace_id TEXT PRIMARY KEY REFERENCES encounters(id) ON DELETE CASCADE, record_id INTEGER NOT NULL, input_version INTEGER NOT NULL)")
        db.execute("INSERT OR IGNORE INTO medical_history SELECT workspace_id,record_id FROM medical_links")


def card_fingerprint(visit):
    return hashlib.sha256(workspace.dump({"card": visit["card"], "notes": visit["notes"]}).encode()).hexdigest()


def linked_record(visit_id):
    with workspace.db() as db:
        visit = workspace.encounter_detail(db, visit_id)
        link = db.execute("SELECT * FROM medical_links WHERE workspace_id=?", (visit_id,)).fetchone()
        return visit, dict(link) if link else None


@router.get("/encounters/{visit_id}/medical")
def medical_record(visit_id: str, user: str = Depends(workspace.require_user)):
    visit, link = linked_record(visit_id)
    record = engine.read_encounter(link["record_id"]) if link else None
    stale = bool(link and link["input_version"] != visit["input_version"])
    refs = []
    if record and not stale:
        with workspace.db() as db:
            run = db.execute(
                """SELECT result, review FROM asr_runs WHERE encounter_id=? AND user_id=?
                   AND review IS NOT NULL ORDER BY input_version DESC LIMIT 1""",
                (visit_id, user),
            ).fetchone()
        sources = {
            source["segment_id"]: source for source in json.loads(run["result"])["segments"]
        } if run and json.loads(run["review"])["applied_input_version"] == visit["input_version"] else {}
        for field, facts in (record.confirmed or record.draft):
            for index, fact in enumerate(facts):
                if fact.edited or fact.source == "Внесено врачом":
                    continue
                matches = [
                    (segment, match.start(), match.end())
                    for segment in visit["transcript"]
                    for match in re.finditer(re.escape(fact.source), segment["text"])
                ]
                if len(matches) == 1 and (segment_id := matches[0][0].get("segment_id")):
                    segment, start, end = matches[0]
                    source = sources.get(segment_id)
                    if not source or source["normalized_text"] != segment["text"]:
                        continue
                    from .medical_spelling import original_quote_range
                    quote_range = original_quote_range(source["raw_text"], source["normalized_text"], start, end)
                    if quote_range is None:
                        continue
                    raw_start, raw_end = quote_range
                    refs.append({
                        "field": field, "index": index, "segment_id": segment_id,
                        "quote": source["raw_text"][raw_start:raw_end],
                        "normalized_quote": fact.source,
                        "start": utf16_offset(source["raw_text"], raw_start),
                        "end": utf16_offset(source["raw_text"], raw_end),
                        "input_version": visit["input_version"],
                    })
    return {"record": record, "stale": stale, "card_fingerprint": card_fingerprint(visit), "source_refs": refs}


class Analyze(BaseModel):
    expected_input_version: int = Field(ge=1)


@router.post("/encounters/{visit_id}/medical/preview")
def preview(visit_id: str, body: Analyze):
    """Read-only live draft: no LLM round-trip, history growth or card overwrite."""
    from .extraction import rule_extract
    with workspace.db() as db:
        visit = workspace.encounter_detail(db, visit_id)
    if visit["input_version"] != body.expected_input_version:
        raise HTTPException(409, "Текст изменён. Обновите предварительный разбор.")
    # Limit work to bounded, complete recent turns. Never truncate a sentence,
    # because its missing end could contain a negation or a question mark.
    recent, length = [], 0
    for segment in reversed(visit["transcript"]):
        line = f"{segment['speaker'] or 'Неизвестно'}: {segment['text']}"
        if length + len(line) > 30000:
            break
        recent.append(line)
        length += len(line) + 1
    draft = rule_extract("\n".join(reversed(recent)))
    return {
        "record": None, "preview": draft.model_dump(), "mode": "rules",
        "input_version": visit["input_version"], "stale": False,
        "card_fingerprint": card_fingerprint(visit), "source_refs": [],
        "warning": "Предварительный разбор по явным фразам. Сложные формулировки могут быть пропущены; карточка не изменена.",
    }


@router.post("/encounters/{visit_id}/medical")
async def analyze(visit_id: str, body: Analyze, user: str = Depends(workspace.require_user)):
    visit, link = linked_record(visit_id)
    if visit["input_version"] != body.expected_input_version:
        raise HTTPException(409, "Текст изменён. Обновите приём перед разбором.")
    if link and link["input_version"] == visit["input_version"]:
        return medical_record(visit_id, user)
    transcript = "\n".join(f"{segment['speaker'] or 'Говорящий 1'}: {segment['text']}" for segment in visit["transcript"] if segment["text"].strip())
    if len(transcript.strip()) < 3 or len(transcript) > 30000:
        raise HTTPException(422, "Текст разбора должен содержать от 3 до 30000 символов")
    payload = EncounterCreate(transcript=transcript)
    record = await engine.create_encounter(payload)
    with workspace.db() as db:
        current = workspace.encounter_detail(db, visit_id)
        if current["input_version"] != body.expected_input_version:
            engine.delete_encounter(record.id)
            raise HTTPException(409, "Текст изменился во время разбора. Результат не применён.")
        db.execute("INSERT INTO medical_links VALUES(?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET record_id=excluded.record_id,input_version=excluded.input_version", (visit_id, record.id, visit["input_version"]))
        db.execute("INSERT OR IGNORE INTO medical_history VALUES(?,?)", (visit_id, record.id))
        workspace.audit(db, "medical_analysis", visit_id)
    return medical_record(visit_id, user)


class Apply(BaseModel):
    expected_version: int = Field(ge=1)
    expected_input_version: int = Field(ge=1)
    card_fingerprint: str


@router.post("/encounters/{visit_id}/medical/apply")
def apply_record(visit_id: str, body: Apply):
    visit, link = linked_record(visit_id)
    if not link:
        raise HTTPException(404, "Сначала выполните разбор")
    record = engine.read_encounter(link["record_id"])
    if record.version != body.expected_version or record.status != "confirmed":
        raise HTTPException(409, "Сначала сохраните и подтвердите актуальную медицинскую запись.")
    with workspace.db() as db:
        visit = workspace.encounter_detail(db, visit_id)
        if link["input_version"] != visit["input_version"] or body.expected_input_version != visit["input_version"]:
            raise HTTPException(409, "Текст изменился. Выполните новый разбор.")
        if body.card_fingerprint != card_fingerprint(visit):
            raise HTTPException(409, "Карточка изменена в другом окне. Обновите приём и сопоставьте правки.")
        card = visit["card"]
        draft = record.confirmed
        for destination, source in {"complaints": "complaints", "duration": "duration", "history": "anamnesis", "medications": "medications"}.items():
            facts = getattr(draft, source)
            if not facts:
                continue  # Do not erase data entered manually by the doctor.
            quotes = [re.sub(r"^(?:Пациент|Врач|Говорящий \d+):\s*", "", fact.source) for fact in facts]
            indices = [i for i, segment in enumerate(visit["transcript"]) if any(quote in segment["text"] for quote in quotes)]
            card[destination] = {"value": "; ".join(fact.value for fact in facts), "status": "confirmed", "source": indices[0] if indices else None}
        notes = re.sub(r"\n?\[MedSecretar\][\s\S]*?\[/MedSecretar\]", "", visit["notes"]).rstrip()
        if draft.temperature:
            notes += "\n[MedSecretar]\nТемпература (проверено врачом): " + "; ".join(fact.value for fact in draft.temperature) + "\n[/MedSecretar]"
        db.execute("UPDATE encounters SET card=?,notes=? WHERE id=?", (workspace.dump(card), notes.strip(), visit_id))
        workspace.audit(db, "medical_record_applied", visit_id)
        return workspace.encounter_detail(db, visit_id)


@router.get("/backup")
def integrated_backup():
    """Include main engine records along with patients and documents."""
    import io
    import zipfile
    from fastapi.responses import Response
    from .db import Encounter, SessionLocal
    response = workspace.backup()
    output = io.BytesIO(response.body)
    with SessionLocal() as session:
        records = [engine.view(record).model_dump(mode="json") for record in session.query(Encounter).order_by(Encounter.id).all()]
    with zipfile.ZipFile(output, "a", zipfile.ZIP_DEFLATED) as bundle:
        bundle.writestr("medical-records.json", json.dumps(records, ensure_ascii=False))
    return Response(output.getvalue(), media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="priem-backup.zip"'})



def linked_ids(visit_ids):
    with workspace.db() as db:
        return [row[0] for visit_id in visit_ids for row in db.execute("SELECT record_id FROM medical_history WHERE workspace_id=?", (visit_id,))]


def remove_medical_records(ids):
    from .db import SessionLocal, Encounter
    with SessionLocal() as session:
        session.query(Encounter).filter(Encounter.id.in_(ids)).delete(synchronize_session=False)
        session.commit()


@router.delete("/encounters/{visit_id}")
def delete_visit(visit_id: str):
    ids = linked_ids([visit_id])
    result = workspace.delete_encounter(visit_id)
    remove_medical_records(ids)
    return result


@router.delete("/patients/{patient_id}")
def delete_patient(patient_id: str):
    with workspace.db() as db:
        visits = [row[0] for row in db.execute("SELECT id FROM encounters WHERE patient_id=?", (patient_id,))]
    ids = linked_ids(visits)
    result = workspace.delete_patient(patient_id)
    remove_medical_records(ids)
    return result


@router.post("/demo/reset")
def reset_demo():
    with workspace.db() as db:
        visits = [row[0] for row in db.execute("SELECT e.id FROM encounters e JOIN patients p ON p.id=e.patient_id WHERE p.demo=1")]
    ids = linked_ids(visits)
    result = workspace.reset_demo()
    remove_medical_records(ids)
    return result
