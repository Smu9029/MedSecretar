from types import SimpleNamespace

from app import audio
from app.audio import overlapping_speaker


def test_speech_in_a_gap_is_not_assigned_to_an_unrelated_voice():
    turns = [(0.0, 1.0, "A"), (3.0, 4.0, "B")]
    assert overlapping_speaker(turns, 1.5, 2.5) is None


def test_speaker_match_uses_total_speech_duration():
    turns = [(0.0, 0.8, "A"), (0.8, 2.0, "B"), (2.0, 2.8, "A")]
    assert overlapping_speaker(turns, 0.0, 2.8) == "A"


def test_voice_change_inside_one_whisper_segment_splits_the_text():
    segment = SimpleNamespace(start=0, end=4, text="Что беспокоит? Болит горло.", words=[
        SimpleNamespace(start=0, end=1, word=" Что"),
        SimpleNamespace(start=1, end=2, word=" беспокоит?"),
        SimpleNamespace(start=2, end=3, word=" Болит"),
        SimpleNamespace(start=3, end=4, word=" горло."),
    ])
    transcript = audio.speaker_transcript([segment], [(0, 2, "A"), (2, 4, "B")])
    assert transcript == "Говорящий 1: Что беспокоит?\nГоворящий 2: Болит горло."


def test_transcription_preserves_voice_labels_and_unmatched_speech(monkeypatch):
    monkeypatch.setenv("HF_TOKEN", "test-token")
    segments = [
        SimpleNamespace(start=0, end=1, text="Что беспокоит?"),
        SimpleNamespace(start=1, end=2, text="Болит горло."),
        SimpleNamespace(start=2, end=3, text="Неуверенно распознанный фрагмент."),
        SimpleNamespace(start=3, end=4, text="Как давно?"),
    ]
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(transcribe=lambda *args, **kwargs: (iter(segments), None)))
    monkeypatch.setattr(audio, "diarization_audio", lambda path: {"waveform": "synthetic waveform", "sample_rate": 16000})
    turns = [(SimpleNamespace(start=0, end=1), "doctor_voice"), (SimpleNamespace(start=1, end=2), "patient_voice"), (SimpleNamespace(start=3, end=4), "doctor_voice")]
    monkeypatch.setattr(audio, "diarization_pipeline", lambda: lambda path: SimpleNamespace(exclusive_speaker_diarization=turns))
    transcript, warning = audio.transcribe(b"synthetic audio placeholder", ".wav")
    assert transcript.splitlines() == [
        "Говорящий 1: Что беспокоит?",
        "Говорящий 2: Болит горло.",
        "Неизвестно: Неуверенно распознанный фрагмент.",
        "Говорящий 1: Как давно?",
    ]
    assert warning is None
