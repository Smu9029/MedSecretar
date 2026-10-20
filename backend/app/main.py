from contextlib import asynccontextmanager
from importlib.util import find_spec
from pathlib import Path
import os

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from .audio import transcribe
from .db import Encounter, SessionLocal, init_db
from .extraction import extract
from .models import Draft, EncounterCreate, EncounterUpdate, EncounterView, RoleAnalysis, RoleAnalysisRequest, utc_now
from .speakers import analyze_roles, attribute_draft, role_model, validate_assignments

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
    draft = await extract(payload.transcript, roles)
    with SessionLocal() as session:
        record = Encounter(transcript=payload.transcript, draft=draft.model_dump(), speaker_roles={label: value.model_dump() for label, value in roles.items()})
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
        record.speaker_roles = {label: value.model_dump() for label, value in roles.items()}
        record.draft = attribute_draft(payload.draft, record.transcript, roles).model_dump()
        session.commit()
        session.refresh(record)
        return view(record)


@app.post("/api/encounters/{encounter_id}/confirm", response_model=EncounterView)
def confirm_encounter(encounter_id: int):
    with SessionLocal() as session:
        record = get_record(session, encounter_id)
        if record.status != "draft":
            raise HTTPException(409, "Документ уже подтверждён")
        roles = validate_assignments(record.transcript, view(record).speaker_roles)
        if any(not value.confirmed for value in roles.values()):
            raise HTTPException(409, "Сначала проверьте и подтвердите роли всех говорящих. Неясную роль можно оставить неопределённой.")
        record.draft = attribute_draft(Draft.model_validate(record.draft), record.transcript, roles).model_dump()
        record.confirmed = record.draft
        record.status = "confirmed"
        record.confirmed_at = utc_now()
        session.commit()
        session.refresh(record)
        return view(record)


@app.delete("/api/encounters/{encounter_id}", status_code=204)
def delete_encounter(encounter_id: int):
    with SessionLocal() as session:
        record = get_record(session, encounter_id)
        session.delete(record)
        session.commit()


@app.post("/api/transcribe")
async def transcribe_audio(file: UploadFile = File(...), num_speakers: int | None = Form(None, ge=1, le=16)):
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_AUDIO:
        raise HTTPException(415, "Поддерживаются webm, wav, mp3, m4a и ogg")
    data = await file.read(MAX_AUDIO_BYTES + 1)
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "Аудио должно быть не больше 25 МБ")
    if not data:
        raise HTTPException(400, "Пустой аудиофайл")
    try:
        transcript, warning = await run_in_threadpool(transcribe, data, suffix, num_speakers=num_speakers)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    if not transcript:
        raise HTTPException(422, "Не удалось распознать речь")
    return {"transcript": transcript, "warning": warning}
