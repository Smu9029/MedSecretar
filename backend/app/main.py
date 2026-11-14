from contextlib import asynccontextmanager
from importlib.util import find_spec
from pathlib import Path
import os

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import update
from sqlalchemy.orm import Session

from .audio import transcribe
from .db import Encounter, SessionLocal, init_db
from .extraction import extract
from .models import Draft, EncounterCreate, EncounterConfirm, EncounterUpdate, EncounterView, RoleAnalysis, RoleAnalysisRequest, utc_now
from .speakers import transcript_turns, analyze_roles, attribute_draft, role_model, validate_assignments

MAX_AUDIO_BYTES = 25 * 1024 * 1024
ALLOWED_AUDIO = {".webm", ".wav", ".mp3", ".m4a", ".ogg"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Медсекретарь API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_credentials=False, allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type"])


def view(record: Encounter) -> EncounterView:
    return EncounterView(
        id=record.id,
        version=record.version,
        extraction_mode=record.extraction_mode,
        extraction_model=record.extraction_model,
        extraction_warning=record.extraction_warning,
        transcript=record.transcript,
        speaker_roles=record.speaker_roles or {},
        draft=Draft.model_validate(record.draft),
        confirmed=Draft.model_validate(record.confirmed) if record.confirmed else None,
        status=record.status,
        created_at=record.created_at,
        confirmed_at=record.confirmed_at,
    )


def get_record(session: Session, encounter_id: int) -> Encounter:
    record = session.get(Encounter, encounter_id)
    if not record:
        raise HTTPException(404, "Приём не найден")
    return record


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/features")
def features():
    diarization_installed = find_spec("pyannote") is not None
    diarization_configured = diarization_installed and bool(os.getenv("HF_TOKEN"))
    return {
        "audio": find_spec("faster_whisper") is not None,
        "diarization": diarization_configured,
        "diarization_status": "configured" if diarization_configured else "requires_token" if diarization_installed else "not_installed",
        "llm": bool(os.getenv("OLLAMA_MODEL")),
        "roles_model": bool(role_model()),
    }


@app.post("/api/encounters", response_model=EncounterView, status_code=201)
async def create_encounter(payload: EncounterCreate):
    try:
        roles = validate_assignments(payload.transcript, payload.speaker_roles)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    result = await extract(payload.transcript, roles)
    with SessionLocal() as session:
        record = Encounter(transcript=payload.transcript, draft=result.draft.model_dump(), extraction_mode=result.mode, extraction_model=result.model, extraction_warning=result.warning, speaker_roles={label: value.model_dump() for label, value in roles.items()})
        session.add(record)
        session.commit()
        session.refresh(record)
        return view(record)


@app.post("/api/speakers/analyze", response_model=RoleAnalysis)
async def analyze_speakers(payload: RoleAnalysisRequest):
    return await analyze_roles(payload.transcript)


@app.get("/api/encounters", response_model=list[EncounterView])
def list_encounters():
    with SessionLocal() as session:
        records = session.query(Encounter).order_by(Encounter.id.desc()).limit(20).all()
        return [view(record) for record in records]


@app.get("/api/encounters/{encounter_id}", response_model=EncounterView)
def read_encounter(encounter_id: int):
    with SessionLocal() as session:
        return view(get_record(session, encounter_id))


@app.put("/api/encounters/{encounter_id}/draft", response_model=EncounterView)
def update_draft(encounter_id: int, payload: EncounterUpdate):
    with SessionLocal() as session:
        record = get_record(session, encounter_id)
        if record.status != "draft":
            raise HTTPException(409, "Подтверждённый документ нельзя изменять")
        supplied = payload.speaker_roles if payload.speaker_roles is not None else view(record).speaker_roles
        try:
            roles = validate_assignments(record.transcript, supplied)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        draft = validate_fact_sources(payload.draft, record.transcript, Draft.model_validate(record.draft))
        draft = attribute_draft(draft, record.transcript, roles)
        return write_version(session, record, payload.expected_version, {
            "speaker_roles": {label: value.model_dump() for label, value in roles.items()},
            "draft": draft.model_dump(),
        })


def validate_fact_sources(draft: Draft, transcript: str, previous: Draft) -> Draft:
    data = {}
    for field, facts in draft:
        old = {(fact.value, fact.source): fact for fact in getattr(previous, field)}
        data[field] = []
        for fact in facts:
            manual = fact.source == "Внесено врачом"
            if not manual and (fact.source not in transcript or fact.source.strip().rstrip(":").casefold() in {turn.label.casefold() for turn in transcript_turns(transcript) if turn.label}):
                raise HTTPException(422, "Цитата не найдена в расшифровке. Для нового ручного факта используйте источник «Внесено врачом».")
            previous_fact = old.get((fact.value, fact.source))
            # Provenance is derived on the server; the client cannot erase an edit.
            edited = manual or previous_fact is None or bool(previous_fact.edited)
            data[field].append(fact.model_copy(update={"edited": edited}))
    return Draft(**data)


def write_version(session: Session, record: Encounter, expected: int, values: dict) -> EncounterView:
    result = session.execute(
        update(Encounter).where(
            Encounter.id == record.id, Encounter.version == expected, Encounter.status == "draft",
        ).values(**values, version=Encounter.version + 1),
        execution_options={"synchronize_session": False},
    )
    if result.rowcount != 1:
        session.rollback()
        raise HTTPException(409, "Приём изменён в другом окне или уже подтверждён. Обновите запись перед сохранением.")
    session.commit()
    session.refresh(record)
    return view(record)


@app.post("/api/encounters/{encounter_id}/confirm", response_model=EncounterView)
def confirm_encounter(encounter_id: int, payload: EncounterConfirm):
    with SessionLocal() as session:
        record = get_record(session, encounter_id)
        if record.status != "draft":
            raise HTTPException(409, "Документ уже подтверждён")
        roles = validate_assignments(record.transcript, view(record).speaker_roles)
        if any(not value.confirmed for value in roles.values()):
            raise HTTPException(409, "Сначала проверьте и подтвердите роли всех говорящих. Неясную роль можно оставить неопределённой.")
        original = Draft.model_validate(record.draft)
        draft = attribute_draft(validate_fact_sources(original, record.transcript, original), record.transcript, roles)
        return write_version(session, record, payload.expected_version, {
            "draft": draft.model_dump(), "confirmed": draft.model_dump(),
            "status": "confirmed", "confirmed_at": utc_now(),
        })


@app.delete("/api/encounters/{encounter_id}", status_code=204)
def delete_encounter(encounter_id: int):
    with SessionLocal() as session:
        record = get_record(session, encounter_id)
        session.delete(record)
        session.commit()


async def read_audio_upload(file: UploadFile) -> tuple[bytes, str]:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_AUDIO:
        raise HTTPException(415, "Поддерживаются webm, wav, mp3, m4a и ogg")
    data = await file.read(MAX_AUDIO_BYTES + 1)
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "Аудио должно быть не больше 25 МБ")
    if not data:
        raise HTTPException(400, "Пустой аудиофайл")
    return data, suffix


@app.post("/api/transcribe")
async def transcribe_audio(file: UploadFile = File(...), num_speakers: int | None = Form(None, ge=1, le=16)):
    data, suffix = await read_audio_upload(file)
    try:
        transcript, warning = await run_in_threadpool(transcribe, data, suffix, num_speakers=num_speakers)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    if not transcript:
        raise HTTPException(422, "Не удалось распознать речь")
    return {"transcript": transcript, "warning": warning}
