from types import SimpleNamespace

import pytest

from app import audio, nemotron


@pytest.fixture
def recognition(monkeypatch):
    monkeypatch.setenv("DIARIZATION_BACKEND", "nemotron")
    monkeypatch.delenv("HF_TOKEN", raising=False)
    monkeypatch.delenv("DIARIZATION_NUM_SPEAKERS", raising=False)
    monkeypatch.setattr(audio, "recognition_audio", lambda path: (str(path), None))
    captured = {}
    words = [SimpleNamespace(start=0, end=1, word=" Вопрос"), SimpleNamespace(start=1, end=2, word=" Ответ")]

    def transcribe(path, **options):
        captured.update(options)
        return iter([SimpleNamespace(start=0, end=2, text="Вопрос Ответ", words=words)]), None

    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(transcribe=transcribe))
    monkeypatch.setattr(audio, "diarization_pipeline", lambda: pytest.fail("Must not invoke pyannote"))
    return captured


def test_nemotron_preserves_voice_changes_without_hugging_face_token(monkeypatch, recognition):
    monkeypatch.setattr(nemotron, "separate", lambda path: [(0, 1, "0"), (1, 2, "1")])
    text, warning = audio.transcribe(b"test", ".wav")
    assert text == "Говорящий 1: Вопрос\nГоворящий 2: Ответ"
    assert recognition["word_timestamps"] is True
    assert warning is None


def test_nemotron_failure_keeps_text_unknown_instead_of_switching_models(monkeypatch, recognition):
    def fail(path):
        raise ImportError("optional dependency unavailable")
    monkeypatch.setattr(nemotron, "separate", fail)
    text, warning = audio.transcribe(b"test", ".wav")
    assert text == "Неизвестно: Вопрос Ответ"
    assert "Nemotron" in warning and "весов" in warning


def test_nemotron_overlapping_voices_are_not_forced_onto_one_person(monkeypatch, recognition):
    monkeypatch.setattr(nemotron, "separate", lambda path: [(0, 2, "0"), (.1, 1.9, "1")])
    text, warning = audio.transcribe(b"test", ".wav")
    assert text.startswith("Неизвестно:") and "Говорящий" not in text
    assert "Неизвестно" in warning


def test_known_count_is_not_silently_forced_on_nemotron(monkeypatch, recognition):
    monkeypatch.setattr(nemotron, "separate", lambda path: [(0, 2, "0")])
    _, warning = audio.transcribe(b"test", ".wav", num_speakers=2)
    assert "автоматически" in warning and "не фиксируется" in warning


def test_empty_nemotron_output_warns_instead_of_claiming_success(monkeypatch, recognition):
    monkeypatch.setattr(nemotron, "separate", lambda path: [])
    text, warning = audio.transcribe(b"test", ".wav")
    assert text.startswith("Неизвестно:")
    assert "не нашёл" in warning


def test_capability_reports_selected_backend_and_does_not_require_token_for_nemotron(monkeypatch):
    monkeypatch.setattr(audio, "find_spec", lambda name: object())
    monkeypatch.delenv("HF_TOKEN", raising=False)
    monkeypatch.setenv("DIARIZATION_BACKEND", "nemotron")
    assert audio.diarization_features()["diarization"] is True
    monkeypatch.setenv("DIARIZATION_BACKEND", "pyannote")
    assert audio.diarization_features()["diarization_status"] == "requires_token"
    monkeypatch.setenv("DIARIZATION_BACKEND", "none")
    assert audio.diarization_features()["diarization_status"] == "disabled"


def test_invalid_backend_fails_before_loading_models(monkeypatch):
    monkeypatch.setenv("DIARIZATION_BACKEND", "misspelled")
    monkeypatch.setattr(audio, "whisper_model", lambda: pytest.fail("Validate first"))
    with pytest.raises(RuntimeError, match="DIARIZATION_BACKEND"):
        audio.transcribe(b"test", ".wav")


def test_chunk_generator_preserves_context_and_flushes_the_last_partial_chunk():
    calls = []

    def process(data, **options):
        calls.append((list(data), options))
        return options

    class Processor:
        num_samples_first_audio_chunk = 6
        num_samples_per_audio_chunk = 7
        num_mel_frames_per_step = 4
        audio_chunk_start = staticmethod(lambda cursor: cursor - 1)
        __call__ = staticmethod(process)
    list(nemotron.chunks(Processor(), list(range(15))))
    assert [data for data, _ in calls] == [list(range(6)), list(range(3, 10)), list(range(7, 14)), list(range(11, 15))]
    assert calls[0][1]["is_first_audio_chunk"] is True
    assert calls[-1][1]["is_last_audio_chunk"] is True
    assert all(options["is_streaming"] for _, options in calls)
