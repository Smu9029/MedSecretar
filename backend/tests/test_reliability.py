"""Regression checks using fictional transcripts and isolated storage."""
import asyncio
import json
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from app import extraction, main
from app.db import Base
from app.extraction import rule_extract
from app.models import Draft, Fact

@pytest.fixture
def client(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    monkeypatch.setattr(main, "SessionLocal", sessionmaker(bind=engine, expire_on_commit=False))
    monkeypatch.setattr(main, "init_db", lambda: Base.metadata.create_all(engine))
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    with TestClient(main.app) as client:
        yield client
    engine.dispose()

def create(client):
    r = client.post("/api/encounters", json={"transcript": "Пациент: болит горло."}).json()
    return f"/api/encounters/{r['id']}", r

@pytest.mark.parametrize("text", ["Кашель отрицает.", "Кашель отсутствует.", "Нет кашля, насморк отрицает.", "Ибупрофен не принимал.", "Есть кашель?", "Принимали парацетамол?", "У мамы кашель.", "Если будет кашель, принимайте парацетамол."])
def test_abstains_on_uncertain_clauses(text):
    assert all(not facts for _, facts in rule_extract("Пациент: " + text))

def test_multiple_measurements():
    d = rule_extract("Пациент: Вчера температура 39, сегодня температура 36.6.")
    assert [f.value for f in d.temperature] == ["39 °C", "36.6 °C"]

def test_next_positive_sentence_is_kept():
    d = rule_extract("Пациент: Ибупрофен не принимал. Болит горло.")
    assert not d.medications
    assert d.complaints[0].value == "боль в горле"


def test_model_quote_recovers_verbatim_source_from_unique_speech():
    transcript = "Врач: Что беспокоит?\nПациент: Жжёт  в горле."
    proposed = Draft(complaints=[Fact(value="жжение в горле", source="жжет в горле")])
    assert extraction.verified(proposed, transcript).complaints[0].source == "Жжёт  в горле"


@pytest.mark.parametrize("transcript,source", [
    ("Говорящий 1: Болит\nГоворящий 2: в пояснице", "болит в пояснице"),
    ("Врач: Болит горло?\nПациент: БОЛИТ  ГОРЛО", "болит горло"),
    ("Пациент: Перенёс простуду", "нес простуду"),
])
def test_model_quote_recovery_rejects_ambiguous_or_spliced_evidence(transcript, source):
    proposed = Draft(complaints=[Fact(value="жалоба", source=source)])
    assert extraction.verified(proposed, transcript).complaints == []

def test_stale_write_and_stale_confirmation(client):
    url, original = create(client)
    d = json.loads(json.dumps(original["draft"]))
    d["complaints"][0]["value"] = "Исправлено врачом"
    saved = client.put(url + "/draft", json={"draft": d, "expected_version": original["version"]})
    assert saved.status_code == 200
    assert client.put(url + "/draft", json={"draft": original["draft"], "expected_version": original["version"]}).status_code == 409
    assert client.get(url).json()["draft"]["complaints"][0]["value"] == "Исправлено врачом"
    assert client.post(url + "/confirm", json={"expected_version": original["version"]}).status_code == 409
    confirmed = client.post(url + "/confirm", json={"expected_version": saved.json()["version"]})
    assert confirmed.status_code == 200
    assert confirmed.json()["version"] == saved.json()["version"] + 1

def test_versions_are_required(client):
    url, r = create(client)
    assert client.put(url + "/draft", json={"draft": r["draft"]}).status_code == 422
    assert client.post(url + "/confirm").status_code == 422

@pytest.mark.parametrize("edited", [True, False])
def test_missing_quote_rejected(client, edited):
    url, r = create(client)
    r["draft"]["complaints"][0].update(source="Несуществующая цитата", edited=edited)
    assert client.put(url + "/draft", json={"draft": r["draft"], "expected_version": r["version"]}).status_code == 422
    assert client.get(url).json()["version"] == r["version"]

def test_manual_edit_provenance_is_server_derived(client):
    url, r = create(client)
    r["draft"]["complaints"][0].update(value="Правка врача", edited=False)
    r["draft"]["anamnesis"] = [{"value": "Дополнение", "source": "Внесено врачом", "edited": False}]
    saved = client.put(url + "/draft", json={"draft": r["draft"], "expected_version": r["version"]}).json()
    assert saved["draft"]["complaints"][0]["edited"]
    assert saved["draft"]["anamnesis"][0]["edited"]
    saved["draft"]["complaints"][0]["edited"] = False
    again = client.put(url + "/draft", json={"draft": saved["draft"], "expected_version": saved["version"]}).json()
    assert again["draft"]["complaints"][0]["edited"]

@pytest.mark.parametrize("field", ["value", "source"])
def test_whitespace_rejected(client, field):
    url, r = create(client)
    r["draft"]["complaints"][0][field] = "   "
    assert client.put(url + "/draft", json={"draft": r["draft"], "expected_version": r["version"]}).status_code == 422

def test_rules_metadata_persisted(client):
    url, r = create(client)
    assert r["extraction_mode"] == "rules" and r["extraction_warning"]
    assert client.get(url).json()["extraction_warning"] == r["extraction_warning"]

@pytest.mark.parametrize("kind", ["bad-json", "http-error", "null", "missing", "success"])
def test_model_response_metadata(monkeypatch, kind):
    monkeypatch.setenv("OLLAMA_MODEL", "test-model")
    real_client = httpx.AsyncClient
    def respond(request):
        assert json.loads(request.content)["format"]["type"] == "object"
        if kind == "http-error": return httpx.Response(503)
        value = {"response": "not-json"}
        if kind == "null": value = {"response": None}
        if kind == "missing": value = {}
        if kind == "success": value = {"response": json.dumps({"complaints": [{"value": "боль в горле", "source": "болит горло"}, {"value": "выдумка", "source": "нет в тексте"}]})}
        return httpx.Response(200, json=value)
    monkeypatch.setattr(extraction.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(respond), **kw))
    result = asyncio.run(extraction.extract("Пациент: болит горло."))
    assert result.model == "test-model"
    assert result.mode == ("ollama" if kind == "success" else "rules")
    assert bool(result.warning) == (kind != "success")
    assert [f.value for f in result.draft.complaints] == ["боль в горле"]
