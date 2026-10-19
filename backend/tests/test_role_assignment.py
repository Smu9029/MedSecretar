import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app import speakers
from app.db import Base, Encounter
from app.models import Draft, Fact, SpeakerAssignment

DIALOGUE = "Говорящий 1: болит горло.\nГоворящий 2: Проведу осмотр."


def assignment(role, confirmed=True, **kwargs):
    return SpeakerAssignment(role=role, confirmed=confirmed, **kwargs)


@pytest.fixture
def client(monkeypatch):
    from app import main

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    monkeypatch.setattr(main, "SessionLocal", sessionmaker(bind=engine, expire_on_commit=False))
    monkeypatch.setattr(main, "init_db", lambda: Base.metadata.create_all(engine))
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    monkeypatch.delenv("OLLAMA_ROLE_MODEL", raising=False)
    try:
        with TestClient(main.app) as client:
            yield client
    finally:
        engine.dispose()


@pytest.fixture
def mock_model(monkeypatch):
    real_client = httpx.AsyncClient
    monkeypatch.setenv("OLLAMA_ROLE_MODEL", "test-local-model")
    requests = []

    def install(proposals=None, *, content=None, status=200, error=None):
        def respond(request):
            requests.append(json.loads(request.content))
            if error:
                raise error
            value = content if content is not None else json.dumps({"speakers": proposals}, ensure_ascii=False)
            return httpx.Response(status, json={"message": {"content": value}})

        monkeypatch.setattr(speakers.httpx, "AsyncClient", lambda **kwargs: real_client(transport=httpx.MockTransport(respond), **kwargs))
        return requests

    return install


def test_anonymous_voices_start_unassigned_and_explicit_labels_are_reviewed():
    roles = speakers.default_assignments(DIALOGUE + "\nDoctor: Назначенная роль.\nUnknown: Шум.")
    assert set(roles) == {"Говорящий 1", "Говорящий 2", "Врач"}
    assert roles["Говорящий 1"].role == "unknown"
    assert not roles["Говорящий 1"].confirmed
    assert roles["Врач"].role == "doctor"
    assert roles["Врач"].confirmed


def test_parser_normalizes_labels_and_keeps_multiline_speech():
    transcript = "Вводный текст\n SPEAKER 02 : Первая строка.\nПродолжение.\nвРаЧ: Вопрос."
    turns = speakers.transcript_turns(transcript)
    assert [turn.label for turn in turns] == [None, "Говорящий 2", "Врач"]
    assert turns[1].text == "Первая строка.\nПродолжение."


def test_unreviewed_prediction_is_not_used_for_fact_attribution():
    roles = {"Говорящий 1": assignment("patient", confirmed=False, origin="model", evidence=["болит горло."])}
    assert speakers.fact_attribution(DIALOGUE, "болит горло", roles) == ("unknown", "Говорящий 1")
    roles["Говорящий 1"].confirmed = True
    assert speakers.fact_attribution(DIALOGUE, "болит горло", roles) == ("patient", "Говорящий 1")


def test_changing_one_voice_role_updates_all_of_its_facts_without_losing_edits():
    transcript = "Говорящий 1: болит горло.\nГоворящий 2: Вопрос.\nГоворящий 1: Третий день."
    draft = Draft(
        complaints=[Fact(value="Уточнённая боль", source="болит горло", edited=True)],
        duration=[Fact(value="3 дня", source="Третий день")],
    )
    result = speakers.attribute_draft(draft, transcript, {"Говорящий 1": assignment("patient")})
    assert result.complaints[0].value == "Уточнённая боль"
    assert result.complaints[0].edited
    assert result.complaints[0].speaker == result.duration[0].speaker == "patient"
    changed = speakers.attribute_draft(result, transcript, {"Говорящий 1": assignment("doctor")})
    assert changed.complaints[0].speaker == changed.duration[0].speaker == "doctor"
    assert changed.complaints[0].value == "Уточнённая боль"


def test_identical_quote_with_conflicting_assigned_roles_stays_unknown():
    transcript = "Говорящий 1: кашель.\nГоворящий 2: кашель."
    roles = {"Говорящий 1": assignment("patient"), "Говорящий 2": assignment("doctor")}
    assert speakers.fact_attribution(transcript, "кашель", roles) == ("unknown", None)


@pytest.mark.parametrize("bad_roles", [
    {"Говорящий 9": assignment("patient")},
    {"Говорящий 1": assignment("doctor", evidence=["Проведу осмотр."])},
    {"Говорящий 1": assignment("patient", origin="model", evidence=[])},
])
def test_assignments_reject_missing_voices_or_unsubstantiated_evidence(bad_roles):
    with pytest.raises(ValueError):
        speakers.validate_assignments(DIALOGUE, bad_roles)


def test_real_model_response_is_a_proposal_with_owned_quotes(mock_model):
    requests = mock_model([
        {"speaker": "Говорящий 1", "role": "patient", "evidence": ["болит горло."]},
        {"speaker": "Говорящий 2", "role": "doctor", "evidence": ["Проведу осмотр."]},
    ])
    result = asyncio.run(speakers.analyze_roles(DIALOGUE))
    assert not result.warning
    assert result.model == "test-local-model"
    assert result.speakers["Говорящий 1"].role == "patient"
    assert all(not value.confirmed for value in result.speakers.values())
    assert all(value.origin == "model" for value in result.speakers.values())
    request = requests[0]
    assert request["format"]["type"] == "object"
    assert request["options"]["temperature"] == 0
    assert json.loads(request["messages"][1]["content"])["dialogue"][0]["speaker"] == "Говорящий 1"


@pytest.mark.parametrize("proposals", [
    [{"speaker": "Говорящий 1", "role": "doctor", "evidence": ["Проведу осмотр."]}],
    [{"speaker": "Говорящий 1", "role": "patient", "evidence": []}],
    [{"speaker": "Говорящий 9", "role": "doctor", "evidence": ["Проведу осмотр."]}],
    [
        {"speaker": "Говорящий 1", "role": "patient", "evidence": ["болит горло."]},
        {"speaker": "Говорящий 1", "role": "doctor", "evidence": ["болит горло."]},
    ],
])
def test_model_cannot_assign_from_foreign_or_missing_quotes_or_duplicate_voices(mock_model, proposals):
    mock_model(proposals)
    result = asyncio.run(speakers.analyze_roles(DIALOGUE))
    assert result.warning
    assert all(value.role == "unknown" for value in result.speakers.values())
    assert set(result.speakers) == {"Говорящий 1", "Говорящий 2"}


def test_insufficient_context_can_leave_everyone_unknown(mock_model):
    mock_model([
        {"speaker": "Говорящий 1", "role": "unknown", "evidence": []},
        {"speaker": "Говорящий 2", "role": "unknown", "evidence": []},
    ])
    result = asyncio.run(speakers.analyze_roles("Говорящий 1: Здравствуйте.\nГоворящий 2: Добрый день."))
    assert result.warning is None
    assert all(value.role == "unknown" and not value.confirmed for value in result.speakers.values())


@pytest.mark.parametrize("failure", ["bad-json", "bad-role", "http-error", "timeout"])
def test_model_errors_keep_unknown_roles_and_allow_manual_review(mock_model, failure):
    if failure == "bad-json":
        mock_model(content="invalid json")
    elif failure == "bad-role":
        mock_model([{"speaker": "Говорящий 1", "role": "nurse", "evidence": []}])
    elif failure == "http-error":
        mock_model(status=503)
    else:
        mock_model(error=httpx.ReadTimeout("test timeout"))
    result = asyncio.run(speakers.analyze_roles(DIALOGUE))
    assert result.warning
    assert all(value.role == "unknown" and not value.confirmed for value in result.speakers.values())


def test_explicit_roles_do_not_require_a_model_call(mock_model):
    requests = mock_model(error=AssertionError("Unexpected model call"))
    result = asyncio.run(speakers.analyze_roles("Пациент: болит горло.\nВрач: Проведу осмотр."))
    assert not requests
    assert result.speakers["Пациент"].confirmed
    assert result.speakers["Врач"].confirmed


def test_no_model_returns_manual_assignments(monkeypatch):
    monkeypatch.delenv("OLLAMA_ROLE_MODEL", raising=False)
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    result = asyncio.run(speakers.analyze_roles(DIALOGUE))
    assert result.warning and result.model is None
    assert all(value.role == "unknown" for value in result.speakers.values())


def test_role_analysis_endpoint_returns_unreviewed_proposals(client, mock_model):
    mock_model([
        {"speaker": "Говорящий 1", "role": "patient", "evidence": ["болит горло."]},
        {"speaker": "Говорящий 2", "role": "doctor", "evidence": ["Проведу осмотр."]},
    ])
    response = client.post("/api/speakers/analyze", json={"transcript": DIALOGUE})
    assert response.status_code == 200
    assert not response.json()["speakers"]["Говорящий 1"]["confirmed"]
    assert response.json()["speakers"]["Говорящий 2"]["evidence"] == ["Проведу осмотр."]


def test_reviewed_roles_persist_reassign_facts_and_become_immutable(client):
    roles = {"Говорящий 1": assignment("patient", confirmed=False).model_dump(), "Говорящий 2": assignment("doctor", confirmed=False).model_dump()}
    response = client.post("/api/encounters", json={"transcript": DIALOGUE, "speaker_roles": roles})
    assert response.status_code == 201
    record = response.json()
    url = f"/api/encounters/{record['id']}"
    assert record["draft"]["complaints"][0]["speaker"] == "unknown"
    assert client.post(url + "/confirm", json={"expected_version": client.get(url).json()["version"]}).status_code == 409

    record["draft"]["complaints"][0].update(value="Исправлено врачом", edited=True, speaker="doctor")
    for value in roles.values():
        value["confirmed"] = True
    response = client.put(url + "/draft", json={"draft": record["draft"], "speaker_roles": roles, "expected_version": client.get(url).json()["version"]})
    assert response.status_code == 200
    saved = client.get(url).json()
    fact = saved["draft"]["complaints"][0]
    assert fact["speaker"] == "patient"  # The client-provided fact role is recomputed.
    assert fact["speaker_label"] == "Говорящий 1"
    assert fact["value"] == "Исправлено врачом" and fact["edited"]
    assert saved["speaker_roles"] == roles
    assert client.get("/api/encounters").json()[0]["speaker_roles"] == roles

    confirmed = client.post(url + "/confirm", json={"expected_version": client.get(url).json()["version"]})
    assert confirmed.status_code == 200
    assert confirmed.json()["confirmed"]["complaints"][0]["speaker"] == "patient"
    roles["Говорящий 1"]["role"] = "doctor"
    assert client.put(url + "/draft", json={"draft": saved["draft"], "speaker_roles": roles, "expected_version": client.get(url).json()["version"]}).status_code == 409
    assert client.get(url).json()["speaker_roles"]["Говорящий 1"]["role"] == "patient"


def test_unknown_role_can_be_explicitly_reviewed_without_guessing(client):
    roles = {label: assignment("unknown").model_dump() for label in ["Говорящий 1", "Говорящий 2"]}
    record = client.post("/api/encounters", json={"transcript": DIALOGUE, "speaker_roles": roles}).json()
    result = client.post(f"/api/encounters/{record['id']}/confirm", json={"expected_version": record["version"]})
    assert result.status_code == 200
    assert result.json()["confirmed"]["complaints"][0]["speaker"] == "unknown"


def test_assignments_from_another_record_are_rejected(client):
    result = client.post("/api/encounters", json={"transcript": DIALOGUE, "speaker_roles": {"Говорящий 9": assignment("doctor").model_dump()}})
    assert result.status_code == 422
    assert client.get("/api/encounters").json() == []


def test_additive_migration_preserves_old_records_and_is_repeatable(monkeypatch):
    from app import db

    engine = create_engine("sqlite://", poolclass=StaticPool)
    try:
        with engine.begin() as connection:
            connection.execute(text("CREATE TABLE encounters (id INTEGER PRIMARY KEY, transcript TEXT NOT NULL, draft JSON NOT NULL, confirmed JSON, status VARCHAR(20) NOT NULL, created_at DATETIME NOT NULL, confirmed_at DATETIME)"))
            connection.execute(text("INSERT INTO encounters (id, transcript, draft, status, created_at) VALUES (1, :transcript, :draft, 'draft', CURRENT_TIMESTAMP)"), {"transcript": "Пациент: кашель.", "draft": Draft().model_dump_json()})
        monkeypatch.setattr(db, "engine", engine)
        db.init_db()
        db.init_db()
        assert "speaker_roles" in {column["name"] for column in inspect(engine).get_columns("encounters")}
        with Session(engine) as session:
            record = session.get(Encounter, 1)
            assert record.transcript == "Пациент: кашель."
            assert record.speaker_roles == {}
            assert record.draft == Draft().model_dump()
    finally:
        engine.dispose()
