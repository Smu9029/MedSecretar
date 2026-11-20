"""Authenticated batch recognition and explicit transcript review."""

import hashlib
import json
import re
import time
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .asr import profile_catalog
from .audio import transcribe_details, whisper_model
from .main import read_audio_upload
from .workspace import main as workspace

router = APIRouter(prefix="/workspace/api")
User = Annotated[str, Depends(workspace.require_user)]
MAX_SEGMENTS = 500


def init_asr():
    with workspace.db() as db:
        db.execute("CREATE TABLE IF NOT EXISTS asr_preferences (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, profile_id TEXT NOT NULL)")
        db.execute("""
            CREATE TABLE IF NOT EXISTS asr_runs (
                encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                request_id TEXT NOT NULL,
                input_version INTEGER NOT NULL,
                fingerprint TEXT NOT NULL,
                started REAL NOT NULL,
                result TEXT,
                review TEXT,
                PRIMARY KEY(encounter_id, user_id, request_id)
            )
        """)
        db.execute("CREATE INDEX IF NOT EXISTS asr_runs_started ON asr_runs(started) WHERE review IS NULL")
        purge_pending(db)


def purge_pending(db):
    db.execute("DELETE FROM asr_runs WHERE review IS NULL AND started < ?", (time.time() - 86400,))


@router.get("/asr/profiles")
def profiles(user: User):
    return profile_catalog()


class SpeechPreference(BaseModel):
    profile_id: str

    @field_validator("profile_id")
    @classmethod
    def known_profile(cls, value):
        if value not in {item["id"] for item in profile_catalog()}:
            raise ValueError("Неизвестный словарь")
        return value


@router.get("/asr/preference")
def speech_preference(user: User):
    with workspace.db() as db:
        row = db.execute("SELECT profile_id FROM asr_preferences WHERE user_id=?", (user,)).fetchone()
    return {"profile_id": row["profile_id"] if row else None}


@router.put("/asr/preference")
def save_speech_preference(body: SpeechPreference, user: User):
    with workspace.db() as db:
        db.execute("INSERT OR REPLACE INTO asr_preferences(user_id,profile_id) VALUES(?,?)", (user, body.profile_id))
        workspace.audit(db, "speech_dictionary_updated", user)
    return body.model_dump()


@router.post("/asr/prepare")
async def prepare(user: User):
    try:
        await run_in_threadpool(whisper_model)
    except (ImportError, RuntimeError) as exc:
        raise HTTPException(503, "Не удалось подготовить локальную модель распознавания") from exc
    return {"ready": True}


def load_run(db, key):
    row = db.execute(
        "SELECT * FROM asr_runs WHERE encounter_id=? AND user_id=? AND request_id=?", key
    ).fetchone()
    return dict(row) if row else None


def ensure_version(db, visit_id: str, expected: int) -> dict:
    visit = workspace.get_encounter(db, visit_id)
    if visit["input_version"] != expected:
        raise HTTPException(409, "Текст приёма изменился. Сверьте актуальную версию перед применением.")
    return visit


@router.post("/encounters/{visit_id}/asr")
async def recognize(
    visit_id: str, user: User, file: Annotated[UploadFile, File()],
    request_id: Annotated[UUID, Form()],
    input_version: Annotated[int, Form(ge=1)],
    profile_id: Annotated[str, Form(pattern=r"^[a-z][a-z0-9-]{0,31}$")] = "standard",
    realtime: Annotated[bool, Form()] = False,
    offset_ms: Annotated[int, Form(ge=0, le=86400000)] = 0,
):
    if profile_id not in {entry["id"] for entry in profile_catalog()}:
        raise HTTPException(422, "Неизвестный профиль распознавания")
    data, suffix = await read_audio_upload(file)
    fingerprint = hashlib.sha256(data + f"/{suffix}/{input_version}/{profile_id}/{realtime}/{offset_ms}".encode()).hexdigest()
    key = (visit_id, user, str(request_id))
    started = time.time()
    with workspace.db() as db:
        db.execute("BEGIN IMMEDIATE")
        purge_pending(db)
        existing = load_run(db, key)
        if existing:
            if fingerprint != existing["fingerprint"]:
                raise HTTPException(409, "Этот ключ уже использован для другой записи")
            if existing["result"] is not None:
                return json.loads(existing["result"])
            raise HTTPException(409, "Запись уже обрабатывается")
        ensure_version(db, visit_id, input_version)
        db.execute(
            "INSERT INTO asr_runs VALUES(?,?,?,?,?,?,NULL,NULL)",
            (*key, input_version, fingerprint, started),
        )
    try:
        options = {"profile_id": profile_id}
        if realtime:
            options["realtime"] = True
        result = await run_in_threadpool(transcribe_details, data, suffix, **options)
        segments = result["segments"]
        for index, segment in enumerate(segments):
            segment["start_ms"] += offset_ms
            segment["end_ms"] += offset_ms
            segment_id = hashlib.sha256(f"{request_id}/{segment['segment_id']}".encode()).hexdigest()[:24] + f"-{index}"
            segment["segment_id"] = segment_id
            for clarification in segment.get("clarifications", []):
                clarification["segment_id"] = segment_id
        if not segments and not realtime:
            raise HTTPException(422, "В записи не удалось распознать речь")
        if len(segments) > MAX_SEGMENTS or any(len(segment["raw_text"]) > 20000 for segment in segments):
            raise HTTPException(422, "Расшифровка слишком длинная. Загрузите более короткую запись.")
        result.update(request_id=str(request_id), input_version=input_version)
        with workspace.db() as db:
            db.execute("BEGIN IMMEDIATE")
            ensure_version(db, visit_id, input_version)
            db.execute(
                "UPDATE asr_runs SET result=? WHERE encounter_id=? AND user_id=? AND request_id=?",
                (workspace.dump(result), *key),
            )
        return result
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    finally:
        with workspace.db() as db:
            db.execute(
                "DELETE FROM asr_runs WHERE encounter_id=? AND user_id=? AND request_id=? AND started=? AND result IS NULL",
                (*key, started),
            )


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    segment_id: str = Field(pattern=r"^[a-f0-9]{24}-[0-9]+$")
    new: str = Field(min_length=1, max_length=20000)
    reason: str = Field(min_length=1, max_length=300)

    @field_validator("new", "reason")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Поле не может быть пустым")
        return value


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid")
    input_version: int = Field(ge=1)
    edits: list[Edit] = Field(default_factory=list, max_length=MAX_SEGMENTS)
    mode: Literal["replace", "append"] = "replace"
    confirmed: bool = True


@router.put("/encounters/{visit_id}/asr/{request_id}/review")
def review(visit_id: str, request_id: UUID, body: Review, user: User):
    with workspace.db() as db:
        db.execute("BEGIN IMMEDIATE")
        purge_pending(db)
        key = (visit_id, user, str(request_id))
        run = load_run(db, key)
        if not run or run["result"] is None:
            raise HTTPException(404, "Расшифровка не найдена")
        if body.input_version != run["input_version"]:
            raise HTTPException(409, "Версия расшифровки не совпадает с запросом")
        edits = {edit.segment_id: edit for edit in body.edits}
        if len(edits) != len(body.edits):
            raise HTTPException(422, "Повторное исправление одной реплики")
        proposal = body.model_dump()
        proposal["edits"].sort(key=lambda edit: edit["segment_id"])
        if not body.confirmed and (body.mode != "append" or body.edits):
            raise HTTPException(422, "Без проверки можно только добавить реплики без ручных правок")
        previous = json.loads(run["review"]) if run["review"] else None
        if previous and previous["request"] == proposal:
            return workspace.encounter_detail(db, visit_id)
        if previous and (previous["status"] != "unreviewed" or not body.confirmed or body.mode != "append"):
            raise HTTPException(409, "Этот результат уже подтверждён")
        expected = previous["applied_input_version"] if previous else body.input_version
        visit = ensure_version(db, visit_id, expected)
        segments = json.loads(run["result"])["segments"]
        if edits.keys() - {segment["segment_id"] for segment in segments}:
            raise HTTPException(422, "Реплика отсутствует в исходной расшифровке")
        transcript, corrections = [], []
        for segment in segments:
            segment_id = segment["segment_id"]
            edit = edits.get(segment_id)
            text = edit.new if edit else segment["normalized_text"]
            if edit and edit.new != segment["normalized_text"]:
                corrections.append({
                    "segment_id": segment_id,
                    "old": segment["raw_text"],
                    "new": text,
                    "reason": edit.reason,
                    "source": "doctor",
                    "status": "confirmed",
                })
            seconds = segment["start_ms"] // 1000
            transcript.append({
                "speaker": segment["speaker"], "text": text, "time": f"{seconds // 60:02d}:{seconds % 60:02d}",
                "segment_id": segment_id, "start_ms": segment["start_ms"], "end_ms": segment["end_ms"],
            })
        if body.mode == "append":
            if previous:
                replacements = {segment["segment_id"]: segment for segment in transcript}
                existing_ids = {segment.get("segment_id") for segment in visit["transcript"]}
                if replacements.keys() - existing_ids:
                    raise HTTPException(409, "Реплики записи изменились. Сверьте текущий текст.")
                transcript = [replacements.get(segment.get("segment_id"), segment) for segment in visit["transcript"]]
            else:
                transcript = [*visit["transcript"], *transcript]
        if len(transcript) > MAX_SEGMENTS:
            raise HTTPException(422, "В приёме может быть не больше 500 реплик")
        db.execute(
            "UPDATE encounters SET transcript=?, input_version=input_version+1 WHERE id=?",
            (workspace.dump(transcript), visit_id),
        )
        saved = {
            "request": proposal, "corrections": corrections,
            "status": "confirmed" if body.confirmed else "unreviewed",
            "applied_input_version": expected + 1,
        }
        db.execute(
            "UPDATE asr_runs SET review=? WHERE encounter_id=? AND user_id=? AND request_id=?",
            (workspace.dump(saved), *key),
        )
        workspace.audit(db, "asr_review_confirmed" if body.confirmed else "asr_transcript_appended", visit_id)
        return workspace.encounter_detail(db, visit_id)


@router.get("/encounters/{visit_id}/asr/latest")
def latest(visit_id: str, user: User):
    with workspace.db() as db:
        visit = workspace.get_encounter(db, visit_id)
        run = db.execute(
            """SELECT result, review FROM asr_runs WHERE encounter_id=? AND user_id=? AND review IS NOT NULL
               ORDER BY input_version DESC LIMIT 1""",
            (visit_id, user),
        ).fetchone()
        if run is None:
            return None
        saved = json.loads(run["review"])
        return {
            **json.loads(run["result"]),
            "corrections": saved["corrections"],
            "status": saved["status"],
            "applied_input_version": saved["applied_input_version"],
            "stale": visit["input_version"] != saved["applied_input_version"],
        }
