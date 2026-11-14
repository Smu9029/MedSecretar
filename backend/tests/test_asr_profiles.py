from types import SimpleNamespace
from uuid import uuid4

from app import asr_routes, audio
from app.asr import decoder_profile, segment_source
from scripts.benchmark_asr import edits, numeric_form, term_metrics
from test_integrated import authenticated, login, visit


def test_specialties_keep_shared_context_and_bounded_hints():
    profile = decoder_profile("endocrinology", "слово " * 180)
    assert profile["vocabulary_version"] == "ru-med-1"
    assert len(profile["hotwords"]) <= 1000
    assert "при аускультации" in profile["hotwords"]
    assert "тиреотропный гормон" in profile["hotwords"]
    assert "формотерол" not in profile["hotwords"]
    assert "тиреотропный гормон" not in decoder_profile("general", "")["hotwords"]


def example():
    text = "  🩺 Не принимает Эутирокс. Пять микрограммов, не пятнадцать."
    words = [
        SimpleNamespace(word=token, probability=0.4 if token == "Эутирокс." else 0.9)
        for token in text.split()
    ]
    return SimpleNamespace(text=text, start=0.4, end=6.123, words=words)


def test_utf16_range_and_raw_text_are_unchanged():
    segment = segment_source(example(), "a" * 24 + "-0", "Неизвестно")
    assert segment["raw_text"] == example().text
    assert segment["normalized_text"] == example().text.strip()
    assert (segment["start_ms"], segment["end_ms"]) == (400, 6123)
    clarification, = segment["clarifications"]
    raw = segment["raw_text"].encode("utf-16-le")
    assert raw[clarification["start"] * 2:clarification["end"] * 2].decode("utf-16-le") == "Эутирокс."
    assert clarification["start"] == example().text.index("Эутирокс.") + 1
    assert clarification["reason"] == "low_decoder_score"


def test_legacy_and_structured_transcription_share_decoder(monkeypatch):
    for name in ("HF_TOKEN", "WHISPER_HOTWORDS", "WHISPER_LANGUAGE"):
        monkeypatch.delenv(name, raising=False)
    calls = []

    def decode(_path, **options):
        calls.append(options)
        return iter([example()]), None

    model = SimpleNamespace(transcribe=decode, model_version="test@fixture")
    monkeypatch.setattr(audio, "whisper_model", lambda: model)
    monkeypatch.setattr(audio, "version", lambda _: "test")
    legacy, _ = audio.transcribe(b"synthetic fixture", ".wav")
    rich = audio.transcribe_details(b"synthetic fixture", ".wav", profile_id="cardiology")
    assert rich["transcript"] == legacy
    assert rich["segments"][0]["raw_text"] == example().text
    assert not calls[0]["word_timestamps"] and not calls[0]["hotwords"]
    assert calls[1]["word_timestamps"] and "лозартан" in calls[1]["hotwords"]
    assert rich["configuration"]["model_version"] == "test@fixture"


def test_authenticated_asr_review_retry_sources_and_stale_response(monkeypatch):
    counts = []
    segment = segment_source(example(), "a" * 24 + "-0", "Неизвестно")

    def decode(*args, profile_id):
        counts.append(profile_id)
        return {"transcript": segment["normalized_text"], "warning": None, "segments": [segment]}

    monkeypatch.setattr(asr_routes, "transcribe_details", decode)
    with authenticated() as client:
        assert client.get("/workspace/api/asr/profiles").status_code == 401
        login(client)
        assert client.get("/workspace/api/asr/profiles").status_code == 200
        encounter = visit(client)
        version = encounter["input_version"]
        base = f"/workspace/api/encounters/{encounter['id']}"
        request_id = str(uuid4())
        data = {"input_version": version, "request_id": request_id}
        files = {"file": ("fixture.wav", b"fictional fixture")}
        assert client.post(base + "/asr", data={**data, "profile_id": "other"}, files=files).status_code == 422
        result = client.post(base + "/asr", data=data, files=files)
        assert result.status_code == 200, result.text
        assert client.post(base + "/asr", data=data, files=files).json() == result.json()
        assert len(counts) == 1
        assert client.post(base + "/asr", data=data, files={"file": ("fixture.wav", b"different")}).status_code == 409
        review = {"input_version": version, "edits": [{
            "segment_id": segment["segment_id"], "new": "Не принимает Эутирокс.",
            "reason": "Проверено по записи",
        }]}
        route = f"{base}/asr/{request_id}/review"
        assert client.put(route, json={**review, "edits": review["edits"] * 2}).status_code == 422
        response = client.put(route, json=review)
        assert response.status_code == 200, response.text
        saved = response.json()
        assert saved["input_version"] == version + 1
        assert client.put(route, json=review).json() == saved
        latest = client.get(base + "/asr/latest").json()
        assert latest["corrections"][0]["old"] == example().text
        assert latest["corrections"][0]["new"] == saved["transcript"][0]["text"]
        assert latest["segments"][0]["segment_id"] == saved["transcript"][0]["segment_id"]

        next_key = str(uuid4())
        data = {"input_version": saved["input_version"], "request_id": next_key}

        def late_decode(*args, profile_id):
            with asr_routes.workspace.db() as db:
                db.execute("UPDATE encounters SET input_version=input_version+1 WHERE id=?", (encounter["id"],))
            return decode(*args, profile_id=profile_id)

        monkeypatch.setattr(asr_routes, "transcribe_details", late_decode)
        assert client.post(base + "/asr", data=data, files=files).status_code == 409
        assert client.get(base + "/asr/latest").json()["stale"] is True
        assert client.get(base).json()["transcript"] == saved["transcript"]


def test_score_counts_drug_dose_unit_and_negation_changes():
    ref = "не принимает эутирокс пять микрограммов"
    hyp = "принимает эутирокс пятнадцать миллиграммов"
    lexicon = {key: [] for key in ("term", "drug", "investigation", "dose", "negation")}
    lexicon["drug"] = ["эутирокс"]
    counts = term_metrics({"targets": {}}, ref, hyp, lexicon)
    assert counts["dose"]["unexpected"] == ["15 мг"]
    assert counts["dose"]["missing"] == ["5 мкг"]
    assert counts["negation"]["missing"] == ["не принимает"]
    assert counts["drug"]["tp"] == 1
    assert edits(ref.split(), hyp.split()) == {
        "reference": 5, "errors": 3, "substitutions": 2, "deletions": 1, "insertions": 0,
    }
    assert numeric_form("ноль целых пять десятых миллиграмма") == numeric_form("0,5 мг")
