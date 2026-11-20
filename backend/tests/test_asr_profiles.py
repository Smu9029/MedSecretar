import pytest
from types import SimpleNamespace
from uuid import uuid4

from app import asr_routes, audio
from app.asr import decoder_profile, segment_source
from scripts.benchmark_asr import edits, numeric_form, term_metrics
from test_integrated import authenticated, login, visit


def test_specialties_keep_shared_context_and_bounded_hints():
    profile = decoder_profile("endocrinology", "слово " * 180)
    assert profile["vocabulary_version"] == "ru-med-2"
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
    assert calls[0]["word_timestamps"] and not calls[0]["hotwords"]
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


def test_automatic_append_preserves_conversation_and_explicit_review(monkeypatch):
    import copy
    source = segment_source(example(), "b" * 24 + "-0", "Неизвестно")
    monkeypatch.setattr(asr_routes, "transcribe_details", lambda *args, **kw: {
        "transcript": source["normalized_text"], "warning": None, "segments": [copy.deepcopy(source)],
    })
    with authenticated() as client:
        login(client)
        encounter = visit(client)
        base = f"/workspace/api/encounters/{encounter['id']}"
        original = [{"speaker": "Врач", "text": "Есть ли аллергия?", "time": "00:00"}]
        encounter = client.put(base + "/transcript", json={"expected_version": encounter["input_version"], "segments": original}).json()
        key = str(uuid4())
        result = client.post(base + "/asr", data={"input_version": encounter["input_version"], "request_id": key}, files={"file": ("fixture.wav", b"synthetic")}).json()
        segment_id = result["segments"][0]["segment_id"]
        route = base + f"/asr/{key}/review"
        auto = {"input_version": encounter["input_version"], "mode": "append", "confirmed": False}
        appended = client.put(route, json=auto)
        assert appended.status_code == 200, appended.text
        appended = appended.json()
        assert appended["transcript"][:1] == original
        assert len(appended["transcript"]) == 2
        assert client.put(route, json=auto).json() == appended
        assert client.get(base + "/asr/latest").json()["status"] == "unreviewed"
        assert client.put(route, json={**auto, "edits": [{"segment_id": segment_id, "new": "Правка", "reason": "Основание"}]}).status_code == 422
        reviewed = {**auto, "confirmed": True, "edits": [{"segment_id": segment_id, "new": "Не принимает Эутирокс.", "reason": "Сверено врачом"}]}
        response = client.put(route, json=reviewed)
        assert response.status_code == 200, response.text
        fixed = response.json()
        assert len(fixed["transcript"]) == 2
        assert fixed["transcript"][0] == original[0]
        assert fixed["transcript"][1]["text"] == "Не принимает Эутирокс."
        assert fixed["input_version"] == appended["input_version"] + 1
        assert client.put(route, json=reviewed).json() == fixed
        assert client.put(route, json=auto).status_code == 409
        latest = client.get(base + "/asr/latest").json()
        assert latest["status"] == "confirmed" and not latest["stale"]
        assert latest["segments"][0]["raw_text"] == example().text
        assert latest["corrections"][0]["old"] == example().text
        # Uploading identical bytes again creates a separate source occurrence.
        next_key = str(uuid4())
        second = client.post(base + "/asr", data={"input_version": fixed["input_version"], "request_id": next_key}, files={"file": ("fixture.wav", b"synthetic")}).json()
        assert second["segments"][0]["segment_id"] != segment_id
        second_route = base + f"/asr/{next_key}/review"
        second_auto = {"input_version": fixed["input_version"], "mode": "append", "confirmed": False}
        assert client.put(second_route, json=second_auto).status_code == 200
        latest = client.get(base + "/asr/latest").json()
        current = client.get(base).json()
        current = client.put(base + "/transcript", json={"expected_version": current["input_version"], "segments": current["transcript"]}).json()
        assert client.put(second_route, json={**second_auto, "confirmed": True}).status_code == 409
        assert client.get(base).json() == current


def test_append_limit_does_not_overwrite_existing_transcript(monkeypatch):
    import copy
    source = segment_source(example(), "c" * 24 + "-0", "Неизвестно")
    monkeypatch.setattr(asr_routes, "transcribe_details", lambda *args, **kw: {
        "transcript": source["normalized_text"], "warning": None, "segments": [copy.deepcopy(source)],
    })
    with authenticated() as client:
        login(client)
        encounter = visit(client)
        base = f"/workspace/api/encounters/{encounter['id']}"
        segments = [{"speaker": "Пациент", "text": str(i), "time": ""} for i in range(500)]
        current = client.put(base + "/transcript", json={"expected_version": encounter["input_version"], "segments": segments}).json()
        key = str(uuid4())
        assert client.post(base + "/asr", data={"input_version": current["input_version"], "request_id": key}, files={"file": ("fixture.wav", b"synthetic")}).status_code == 200
        response = client.put(base + f"/asr/{key}/review", json={"input_version": current["input_version"], "mode": "append", "confirmed": False})
        assert response.status_code == 422
        assert client.get(base).json() == current


@pytest.fixture(autouse=True)
def fictional_audio_samples(monkeypatch):
    monkeypatch.setenv("DIARIZATION_BACKEND", "pyannote")
    monkeypatch.setattr(audio, "recognition_audio", lambda path: (str(path), None))


def test_standard_profile_keeps_previous_decoder_settings(monkeypatch):
    monkeypatch.delenv("HF_TOKEN", raising=False)
    monkeypatch.delenv("WHISPER_HOTWORDS", raising=False)
    monkeypatch.setenv("WHISPER_LANGUAGE", "ru")
    calls = []
    def decode(*args, **options):
        calls.append(options)
        return iter([example()]), None
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(transcribe=decode, model_version="fixture"))
    monkeypatch.setattr(audio, "version", lambda _: "fixture")
    old, _ = audio.transcribe(b"fictional", ".wav")
    new = audio.transcribe_details(b"fictional", ".wav", profile_id="standard")
    assert calls[0] == calls[1]
    assert not calls[1]["hotwords"] and calls[1]["word_timestamps"]
    assert old == new["transcript"]
    assert decoder_profile("standard", "подсказка оператора")["hotwords"] == "подсказка оператора"
    assert new["configuration"]["vocabulary_version"] is None


def test_prepare_uses_session_and_returns_ready_without_touching_transcript(monkeypatch):
    calls = []
    monkeypatch.setattr(asr_routes, "whisper_model", lambda: calls.append(True))
    with authenticated() as client:
        assert client.post("/workspace/api/asr/prepare").status_code == 401
        login(client)
        encounter = visit(client)
        assert client.post("/workspace/api/asr/prepare").json() == {"ready": True}
        assert calls == [True]
        assert client.get(f"/workspace/api/encounters/{encounter['id']}").json() == encounter
        assert client.get("/workspace/api/asr/profiles").json()[0]["id"] == "standard"


def test_dictionary_preference_is_authenticated_validated_and_persistent():
    with authenticated() as client:
        assert client.get("/workspace/api/asr/preference").status_code == 401
        login(client)
        assert client.get("/workspace/api/asr/preference").json() == {"profile_id": None}
        assert client.put("/workspace/api/asr/preference", json={"profile_id": "unknown"}).status_code == 422
        assert client.put("/workspace/api/asr/preference", json={"profile_id": "cardiology"}).status_code == 200
        # Ordinary appearance preferences cannot overwrite this separate setting.
        assert client.put("/workspace/api/preferences", json={"appearance": "night"}).status_code == 200
        assert client.get("/workspace/api/asr/preference").json() == {"profile_id": "cardiology"}
        assert client.put("/workspace/api/asr/preference", json={"profile_id": "standard"}).status_code == 200
        assert client.get("/workspace/api/asr/preference").json() == {"profile_id": "standard"}


def test_compact_dictionaries_have_no_case_duplicates_and_keep_specialty_priority():
    from app.asr import vocabulary
    config = vocabulary()
    for key in config.specialties:
        hint = decoder_profile(key, "")["hotwords"]
        assert len(hint) <= 600
        assert config.specialties[key].terms[0] in hint
    for terms in [config.general, *(p.terms for p in config.specialties.values())]:
        assert len(terms) == len({term.casefold() for term in terms})


def test_structured_decode_uses_word_turns_for_separate_source_segments(monkeypatch):
    monkeypatch.setenv("HF_TOKEN", "fixture")
    words = [SimpleNamespace(start=i, end=i + 1, word=w, probability=.9)
             for i, w in enumerate([" Что", " беспокоит?", " Болит", " горло."])]
    segment = SimpleNamespace(start=0, end=4, text=" Что беспокоит? Болит горло.", words=words)
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(
        transcribe=lambda *a, **kw: (iter([segment]), None), model_version="fixture"))
    monkeypatch.setattr(audio, "recognition_audio", lambda path: ([], 4))
    monkeypatch.setattr(audio, "version", lambda _: "fixture")
    monkeypatch.setattr(audio, "diarization_audio", lambda path: {})
    turns = [(SimpleNamespace(start=0, end=2), "A"), (SimpleNamespace(start=2, end=4), "B")]
    monkeypatch.setattr(audio, "diarization_pipeline", lambda: lambda *a, **kw: SimpleNamespace(exclusive_speaker_diarization=turns))
    result = audio.transcribe_details(b"fixture", ".wav", profile_id="general")
    assert [s["speaker"] for s in result["segments"]] == ["Говорящий 1", "Говорящий 2"]
    assert [s["normalized_text"] for s in result["segments"]] == ["Что беспокоит?", "Болит горло."]
    assert len({s["segment_id"] for s in result["segments"]}) == 2
    assert result["segments"][1]["start_ms"] == 2000


def test_live_chunks_have_global_times_idempotent_append_and_empty_silence(monkeypatch):
    def decode(data, suffix, *, profile_id, realtime):
        assert realtime and profile_id == "standard"
        sources = [] if data == b"silence" else [segment_source(example(), "c"*24+"-0", "Неизвестно")]
        return {"transcript":"", "segments":sources, "warning":None}
    monkeypatch.setattr(asr_routes,"transcribe_details",decode)
    with authenticated() as client:
        login(client)
        encounter=visit(client)
        base=f"/workspace/api/encounters/{encounter['id']}"
        key=str(uuid4())
        data={"input_version":encounter["input_version"],"request_id":key,"realtime":"true","offset_ms":"12000"}
        response=client.post(base+"/asr",data=data,files={"file":("live.wav",b"speech","audio/wav")})
        assert response.status_code==200,response.text
        result=response.json()
        assert result["segments"][0]["start_ms"]==12400
        body={"input_version":result["input_version"],"mode":"append","confirmed":False,"edits":[]}
        first=client.put(base+f"/asr/{key}/review",json=body).json()
        assert len(first["transcript"])==2 and first["transcript"][-1]["time"]=="00:12"
        # Lost acknowledgement: original upload and append can both be retried.
        assert client.post(base+"/asr",data=data,files={"file":("live.wav",b"speech","audio/wav")}).json()==result
        assert client.put(base+f"/asr/{key}/review",json=body).json()["input_version"]==first["input_version"]
        changed={**data,"offset_ms":"13000"}
        assert client.post(base+"/asr",data=changed,files={"file":("live.wav",b"speech","audio/wav")}).status_code==409
        silence=client.post(base+"/asr",data={**data,"input_version":first["input_version"],"request_id":str(uuid4())},files={"file":("live.wav",b"silence","audio/wav")})
        assert silence.status_code==200 and silence.json()["segments"]==[]
        assert client.get(base).json()["input_version"]==first["input_version"]


def test_realtime_decode_skips_unstable_chunk_diarization(monkeypatch):
    monkeypatch.setenv("HF_TOKEN","fixture")
    calls=[]
    def decode(*args,**options):
        calls.append(options)
        return iter([example()]),None
    monkeypatch.setattr(audio,"whisper_model",lambda:SimpleNamespace(transcribe=decode,model_version="fixture"))
    monkeypatch.setattr(audio,"recognition_audio",lambda path:([],5))
    monkeypatch.setattr(audio,"version",lambda _:"fixture")
    monkeypatch.setattr(audio,"diarization_pipeline",lambda:pytest.fail("Live chunks cannot share local speaker identities"))
    result=audio.transcribe_details(b"fixture",".wav",profile_id="general",realtime=True)
    assert not calls[0]["word_timestamps"]
    assert result["segments"][0]["speaker"]=="Неизвестно"
    assert result["configuration"]["speaker_mode"]=="unassigned_live"
