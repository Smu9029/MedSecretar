import os
import tempfile

os.environ["DATABASE_URL"] = "sqlite:///" + tempfile.mktemp(suffix=".db")

from fastapi.testclient import TestClient

from app.extraction import rule_extract, verified
from app.main import app
from app.models import Draft, Fact


def test_extracts_example_with_verbatim_sources():
    transcript = "Пациент: Третий день температура около 38 градусов, болит горло. Принимал парацетамол."
    draft = rule_extract(transcript)
    assert {fact.value for fact in draft.complaints} == {"повышенная температура", "боль в горле"}
    assert draft.duration[0].value.lower() == "третий день"
    assert draft.temperature[0].source.lower() == "температура около 38"
    assert draft.temperature[0].value == "38 °C"
    assert draft.medications[0].value == "парацетамол"
    assert all(fact.source in transcript and fact.speaker == "patient" for field in draft for fact in field[1])


def test_unquoted_model_fact_is_rejected():
    transcript = "Пациент: Кашель."
    result = verified(Draft(complaints=[Fact(value="кашель", source="Кашель"), Fact(value="пневмония", source="рентген показал пневмонию")]), transcript)
    assert [fact.value for fact in result.complaints] == ["кашель"]


def test_review_confirmation_and_immutable_record():
    with TestClient(app) as client:
        response = client.post("/api/encounters", json={"transcript": "Пациент: болит горло"})
        assert response.status_code == 201
        encounter = response.json()
        encounter_id = encounter["id"]
        draft = encounter["draft"]
        draft["anamnesis"] = [{"value": "Внесено врачом", "source": "Внесено врачом", "speaker": "unknown", "edited": True}]
        assert client.put(f"/api/encounters/{encounter_id}/draft", json={"draft": draft, "expected_version": client.get(f"/api/encounters/{encounter_id}").json()["version"]}).status_code == 200
        confirmed = client.post(f"/api/encounters/{encounter_id}/confirm", json={"expected_version": client.get(f"/api/encounters/{encounter_id}").json()["version"]})
        assert confirmed.status_code == 200
        assert any(item["id"] == encounter_id for item in client.get("/api/encounters").json())
        assert confirmed.json()["confirmed"]["anamnesis"][0]["edited"] is True
        assert client.put(f"/api/encounters/{encounter_id}/draft", json={"draft": draft, "expected_version": client.get(f"/api/encounters/{encounter_id}").json()["version"]}).status_code == 409
        assert client.post(f"/api/encounters/{encounter_id}/confirm", json={"expected_version": client.get(f"/api/encounters/{encounter_id}").json()["version"]}).status_code == 409
        assert client.delete(f"/api/encounters/{encounter_id}").status_code == 204
        assert client.get(f"/api/encounters/{encounter_id}").status_code == 404
