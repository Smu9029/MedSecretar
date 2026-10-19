"""Doctor/patient attribution tests using fictional text and an isolated database."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base
from app.extraction import rule_extract, speaker_of, verified
from app.models import Draft, Fact


@pytest.mark.parametrize(
    ("transcript", "source", "expected"),
    [
        ("Пациент: болит горло.", "болит горло", "patient"),
        ("Врач: Принимайте ибупрофен.", "ибупрофен", "doctor"),
        ("Patient: I have a cough.", "cough", "patient"),
        ("Doctor: When did it start?", "When did it start?", "doctor"),
        ("  пАцИеНт  : болит горло.", "болит горло", "patient"),
        ("\tВРАЧ\t: Уточним жалобы.", "Уточним жалобы", "doctor"),
        ("Врач: Когда началось?\r\nПациент: Третий день.", "Третий день", "patient"),
        ("Пациент: болит горло.\nВрач: Уточним жалобы.", "Уточним жалобы", "doctor"),
        ("Врач: Когда началось?\nПациент: Третий день.", "Третий день", "patient"),
        ("Болит горло.", "Болит горло", "unknown"),
        ("Говорящий 1: Я врач, болит горло.", "болит горло", "unknown"),
        ("Говорящий 2: Я пациент, болит горло.", "болит горло", "unknown"),
        ("Неизвестно: болит горло.", "болит горло", "unknown"),
        ("Пациент: Лечащий врач уточнил жалобы.", "врач уточнил жалобы", "patient"),
        ("Врач: Пациент сообщил о боли.", "Пациент сообщил о боли", "doctor"),
        ("Пациент: болит горло.", "температура 38", "unknown"),
    ],
    ids=[
        "patient-ru", "doctor-ru", "patient-en", "doctor-en", "mixed-case",
        "label-spacing", "windows-line-endings", "patient-first", "doctor-first",
        "no-label", "first-voice-is-not-a-doctor", "second-voice-is-not-a-patient",
        "unknown-label", "doctor-mentioned-by-patient", "patient-mentioned-by-doctor",
        "source-missing",
    ],
)
def test_role_comes_from_the_speaking_turn(transcript, source, expected):
    assert speaker_of(transcript, source) == expected


@pytest.mark.parametrize(
    ("transcript", "expected"),
    [
        ("Пациент: кашель.\nПациент: кашель усилился.", "patient"),
        ("Врач: кашель.\nВрач: кашель сохраняется.", "doctor"),
        ("Врач: кашель?\nПациент: кашель.", "unknown"),
        ("Пациент: кашель.\nВрач: кашель?", "unknown"),
        ("Пациент: кашель.\nГоворящий 2: кашель.", "unknown"),
        ("кашель.\nПациент: кашель.", "unknown"),
    ],
    ids=["same-patient", "same-doctor", "both-roles", "both-roles-reversed", "unassigned-voice", "unlabelled-copy"],
)
def test_repeated_quote_requires_consistent_attribution(transcript, expected):
    assert speaker_of(transcript, "кашель") == expected


@pytest.mark.parametrize("next_label", ["Врач", "Doctor", "Говорящий 2", "Speaker 2", "Неизвестно", "Unknown"])
def test_quote_crossing_speaker_boundaries_is_not_assigned_to_patient(next_label):
    source = f"болит горло.\n{next_label}: Принимали лекарства?"
    assert speaker_of("Пациент: " + source, source) == "unknown"


def test_rule_extraction_keeps_doctor_and_patient_facts_separate():
    transcript = (
        "Врач: Обсудим ибупрофен.\n"
        "Пациент: Третий день болит горло, температура 38. Принимал парацетамол."
    )
    draft = rule_extract(transcript)
    assert draft.duration[0].speaker == "patient"
    assert draft.temperature[0].speaker == "patient"
    assert all(fact.speaker == "patient" for fact in draft.complaints)
    assert {fact.value: fact.speaker for fact in draft.medications} == {
        "ибупрофен": "doctor", "парацетамол": "patient",
    }
    assert all(fact.source in transcript for _, facts in draft for fact in facts)


def test_model_cannot_override_roles_from_the_transcript():
    transcript = "Врач: Обсудим ибупрофен.\nПациент: болит горло."
    proposed = Draft(
        complaints=[Fact(value="боль в горле", source="болит горло", speaker="doctor")],
        medications=[Fact(value="ибупрофен", source="ибупрофен", speaker="patient")],
    )
    result = verified(proposed, transcript)
    assert result.complaints[0].speaker == "patient"
    assert result.medications[0].speaker == "doctor"


def test_verified_quote_spanning_both_roles_remains_unassigned():
    source = "болит горло.\nВрач: Обсудим лечение."
    proposed = Draft(complaints=[Fact(value="боль в горле", source=source, speaker="patient")])
    result = verified(proposed, "Пациент: " + source)
    assert len(result.complaints) == 1
    assert result.complaints[0].source == source
    assert result.complaints[0].speaker == "unknown"


def test_model_role_is_unknown_when_the_quote_belongs_to_both_roles():
    transcript = "Врач: кашель?\nПациент: кашель."
    proposed = Draft(complaints=[Fact(value="кашель", source="кашель", speaker="patient")])
    result = verified(proposed, transcript)
    assert result.complaints[0].speaker == "unknown"


def test_model_cannot_invent_a_role_for_numbered_voices():
    transcript = "Говорящий 1: болит горло.\nГоворящий 2: Принимал парацетамол."
    proposed = Draft(
        complaints=[Fact(value="боль в горле", source="болит горло", speaker="patient")],
        medications=[Fact(value="парацетамол", source="парацетамол", speaker="doctor")],
    )
    result = verified(proposed, transcript)
    assert result.complaints[0].speaker == "unknown"
    assert result.medications[0].speaker == "unknown"


@pytest.fixture
def isolated_client(monkeypatch):
    from app import main

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    monkeypatch.setattr(main, "SessionLocal", sessionmaker(bind=engine, expire_on_commit=False))
    monkeypatch.setattr(main, "init_db", lambda: Base.metadata.create_all(engine))
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    try:
        with TestClient(main.app) as client:
            yield client
    finally:
        engine.dispose()


def test_roles_survive_save_reload_and_confirmation(isolated_client):
    transcript = "Врач: Обсудим ибупрофен.\nПациент: болит горло. Принимал парацетамол."
    response = isolated_client.post("/api/encounters", json={"transcript": transcript})
    assert response.status_code == 201
    encounter = response.json()
    record_url = f"/api/encounters/{encounter['id']}"

    def assert_roles(draft):
        assert draft["complaints"][0]["speaker"] == "patient"
        assert {fact["value"]: fact["speaker"] for fact in draft["medications"]} == {
            "ибупрофен": "doctor", "парацетамол": "patient",
        }

    assert_roles(encounter["draft"])
    encounter["draft"]["complaints"][0].update(value="Боль в горле, проверено", edited=True)
    saved = isolated_client.put(record_url + "/draft", json={"draft": encounter["draft"], "expected_version": isolated_client.get(record_url).json()["version"]})
    assert saved.status_code == 200
    assert_roles(saved.json()["draft"])
    reloaded = isolated_client.get(record_url)
    assert reloaded.status_code == 200
    assert_roles(reloaded.json()["draft"])
    confirmed = isolated_client.post(record_url + "/confirm", json={"expected_version": isolated_client.get(record_url).json()["version"]})
    assert confirmed.status_code == 200
    assert_roles(confirmed.json()["confirmed"])
    assert confirmed.json()["confirmed"]["complaints"][0]["edited"] is True
    assert isolated_client.put(record_url + "/draft", json={"draft": encounter["draft"], "expected_version": isolated_client.get(record_url).json()["version"]}).status_code == 409


def test_api_does_not_assign_roles_from_voice_numbers(isolated_client):
    response = isolated_client.post("/api/encounters", json={
        "transcript": "Говорящий 1: болит горло.\nГоворящий 2: Принимал парацетамол.",
    })
    assert response.status_code == 201
    draft = response.json()["draft"]
    assert draft["complaints"] and draft["medications"]
    assert all(fact["speaker"] == "unknown" for facts in draft.values() for fact in facts)
