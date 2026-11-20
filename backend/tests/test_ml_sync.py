"""Integration boundaries between the new ASR routes and local ML improvements."""
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app import asr_routes, audio, nemotron
from app.asr import segment_source
from app.medical_spelling import correct_medical_spelling, original_quote_range
from test_integrated import authenticated, login, visit


def test_structured_nemotron_preserves_original_and_joins_short_lead_in(monkeypatch):
    words = [SimpleNamespace(word=text, start=start, end=end, probability=.9)
             for text, start, end in [(" Брач", .1, .2), (" здравствуйте", .65, .9),
                                     (" Болит", 1.2, 1.5), (" горло", 1.5, 1.8)]]
    items = [SimpleNamespace(text=" Брач", start=.1, end=.2, words=words[:1]),
             SimpleNamespace(text=" здравствуйте Болит горло", start=.65, end=1.8, words=words[1:])]
    monkeypatch.setenv("DIARIZATION_BACKEND", "nemotron")
    monkeypatch.delenv("HF_TOKEN", raising=False)
    monkeypatch.delenv("DIARIZATION_NUM_SPEAKERS", raising=False)
    monkeypatch.setattr(audio, "recognition_audio", lambda path: ([], 2))
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(
        transcribe=lambda *a, **kw: (iter(items), None), model_version="fixture"))
    monkeypatch.setattr(audio, "version", lambda name: "fixture")
    monkeypatch.setattr(nemotron, "separate", lambda path: [(.6, 1.05, "A"), (1.1, 2, "B")])
    result = audio.transcribe_details(b"fixture", ".wav", profile_id="general")
    segments = result["segments"]
    assert [s["speaker"] for s in segments] == ["Говорящий 1", "Говорящий 1", "Говорящий 2"]
    assert "".join(s["raw_text"] for s in segments) == "".join(s.text for s in items)
    assert segments[0]["raw_text"] == " Брач"
    assert segments[0]["normalized_text"] == "Врач"
    assert segments[0]["normalizations"][0]["old"] == "Брач"
    assert "Nemotron" in result["configuration"]["diarization_model"]
    assert result["configuration"]["decoder_options"]["word_timestamps"]


def test_live_mode_does_not_run_nemotron_but_keeps_spelling_and_source(monkeypatch):
    item = SimpleNamespace(text=" геморой", start=0, end=1, words=None)
    monkeypatch.setenv("DIARIZATION_BACKEND", "nemotron")
    monkeypatch.setattr(nemotron, "separate", lambda path: pytest.fail("No stable voices across live chunks"))
    monkeypatch.setattr(audio, "recognition_audio", lambda path: ([], 1))
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(
        transcribe=lambda *a, **kw: (iter([item]), None), model_version="fixture"))
    monkeypatch.setattr(audio, "version", lambda name: "fixture")
    result = audio.transcribe_details(b"fixture", ".wav", profile_id="standard", realtime=True)
    assert result["segments"][0]["speaker"] == "Неизвестно"
    assert result["segments"][0]["raw_text"] == " геморой"
    assert result["segments"][0]["normalized_text"] == "геморрой"
    assert result["configuration"]["speaker_mode"] == "unassigned_live"
    assert result["warning"] is None


@pytest.mark.parametrize("quote,original_quote", [
    ("геморрой", "геморой"), ("Болит горло", "Болит горло"),
    ("геморрой. Болит", "геморой. Болит"),
])
def test_quote_ranges_account_for_length_changes_and_unicode(quote, original_quote):
    raw = "  🩺 геморой. Болит горло  "
    normalized = correct_medical_spelling(raw.strip())
    start = normalized.index(quote)
    a, b = original_quote_range(raw, normalized, start, start + len(quote))
    assert raw[a:b] == original_quote
    assert original_quote_range(raw, "Изменено вручную", 0, 8) is None


def test_corrected_asr_is_saved_with_original_citations(monkeypatch):
    raw = "  🩺 геморой. Болит горло. Принимал пироцитомол."
    source = segment_source(SimpleNamespace(text=raw, start=0, end=3, words=None), "a" * 24 + "-0", "Пациент")
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    monkeypatch.setattr(asr_routes, "transcribe_details", lambda *a, **kw: {
        "segments": [source], "transcript": source["normalized_text"], "warning": None})
    with authenticated() as client:
        login(client)
        encounter = visit(client)
        base = f"/workspace/api/encounters/{encounter['id']}"
        key = str(uuid4())
        result = client.post(base + "/asr", data={"request_id": key, "input_version": encounter["input_version"]},
                             files={"file": ("fixture.wav", b"fixture")})
        assert result.status_code == 200, result.text
        saved = client.put(base + f"/asr/{key}/review", json={"input_version": encounter["input_version"]})
        assert saved.status_code == 200, saved.text
        current = saved.json()
        assert "парацетамол" in current["transcript"][0]["text"]
        latest = client.get(base + "/asr/latest").json()
        assert latest["segments"][0]["raw_text"] == raw
        assert latest["segments"][0]["normalizations"]
        link = client.post(base + "/medical", json={"expected_input_version": current["input_version"]})
        assert link.status_code == 200, link.text
        refs = link.json()["source_refs"]
        assert {r["field"] for r in refs} >= {"complaints", "medications"}
        for ref in refs:
            assert raw.encode("utf-16-le")[ref["start"] * 2:ref["end"] * 2].decode("utf-16-le") == ref["quote"]
        drug = next(r for r in refs if r["field"] == "medications")
        assert drug["quote"] == "пироцитомол"
        assert drug["normalized_quote"] == "парацетамол"
