from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import audio
from app.audio import overlapping_speaker
from app.medical_spelling import correct_medical_spelling


def test_medical_correction_keeps_speaker_labels_and_the_rest_of_the_sentence():
    transcript = (
        "Говорящий 1: ярослав здравствуйте\n"
        "Говорящий 2: что\n"
        "Говорящий 1: вас беспокоить ярослав\n"
        "Говорящий 2: брач\n"
        "Неизвестно: гей\n"
        "Говорящий 1: почему вы гей\n"
        "Говорящий 2: я брач какой что вас беспокоит"
    )
    expected = (
        "Говорящий 1: ярослав здравствуйте\n"
        "Говорящий 2: что\n"
        "Говорящий 1: вас беспокоить ярослав\n"
        "Говорящий 2: врач\n"
        "Неизвестно: гей\n"
        "Говорящий 1: почему вы гей\n"
        "Говорящий 2: я врач какой что вас беспокоит"
    )
    assert correct_medical_spelling(transcript) == expected


def test_medical_correction_handles_variants_and_preserves_valid_words():
    transcript = "Брач, БРАЧЬ, Крач, крачь. Гимморой, геморой, гемморой, гемморрой. Брак, грач, врач, брачный."
    assert correct_medical_spelling(transcript) == (
        "Врач, ВРАЧ, Врач, врач. Геморрой, геморрой, геморрой, геморрой. Брак, грач, врач, брачный."
    )


def test_transcribe_applies_medical_spelling_even_without_speaker_separation(monkeypatch):
    monkeypatch.setenv("DIARIZATION_BACKEND", "none")
    words = "Три дня гимморой. Антибилатики и пироцитомол не принимал."
    whisper = SimpleNamespace(transcribe=lambda *args, **kwargs: (iter([SimpleNamespace(text=words)]), None))
    monkeypatch.setattr(audio, "whisper_model", lambda: whisper)
    transcript, _ = audio.transcribe(b"placeholder", ".wav")
    assert transcript == "Неизвестно: Три дня геморрой. Антибиотики и парацетамол не принимал."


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


def test_short_lead_in_with_pause_joins_the_following_voice():
    items = [
        SimpleNamespace(words=[SimpleNamespace(start=0.1, end=0.2, word="И")]),
        SimpleNamespace(words=[SimpleNamespace(start=0.65, end=1.0, word="что дальше?")]),
        SimpleNamespace(words=[SimpleNamespace(start=1.2, end=1.6, word="Понятно.")]),
    ]
    assert audio.speaker_transcript(items, [(0.6, 1.05, "A"), (1.1, 1.7, "B")]) == (
        "Говорящий 1: И что дальше?\nГоворящий 2: Понятно."
    )


@pytest.mark.parametrize("turns,overlaps", [
    ([(0, .09, "B"), (.5, 1, "A")], []),
    ([(.5, 1, "A")], [(0.1, .18)]),
    ([(.5, 1, "A")], [(0.25, .3)]),
])
def test_short_lead_in_with_evidence_of_another_voice_stays_unknown(turns, overlaps):
    items = [SimpleNamespace(words=[
        SimpleNamespace(start=0, end=.2, word="Да"),
        SimpleNamespace(start=.5, end=1, word="продолжим"),
    ])]
    assert audio.speaker_transcript(items, turns, overlaps).startswith("Неизвестно: Да\n")


def test_gap_between_different_voices_is_not_attached_to_the_next_one():
    items = [SimpleNamespace(words=[
        SimpleNamespace(start=0, end=.3, word="Понятно"),
        SimpleNamespace(start=.35, end=.45, word="Да"),
        SimpleNamespace(start=.6, end=1, word="продолжим"),
    ])]
    assert audio.speaker_transcript(items, [(0, .3, "A"), (.6, 1, "B")]) == (
        "Говорящий 1: Понятно\nНеизвестно: Да\nГоворящий 2: продолжим"
    )


def test_transcription_preserves_voice_labels_and_unmatched_speech(monkeypatch):
    monkeypatch.setenv("DIARIZATION_BACKEND", "pyannote")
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
    assert warning and "Неизвестно" in warning


@pytest.mark.parametrize("turns,start,end", [
    ([(0, 1, "A")], .99, 2),
    ([(0, 1, "A"), (1, 2, "B")], .8, 1.2),
    ([(0, .55, "A"), (.55, 1, "B")], 0, 1),
    ([(0, 1, "A")], 1, 1),
    ([(0, 1, "A")], 2, 1),
    ([(0, 1, "A")], float("nan"), 1),
])
def test_weak_or_competing_timing_does_not_assign_a_role(turns, start, end):
    assert audio.overlapping_speaker(turns, start, end) is None


def test_duplicate_intervals_cannot_turn_a_minority_voice_into_a_winner():
    turns = [(0, .4, "A")] * 4 + [(.4, 1, "B")]
    assert audio.overlapping_speaker(turns, 0, 1) == "B"


def test_segment_without_word_times_does_not_merge_different_people():
    segment = SimpleNamespace(start=0, end=5, text="Вопрос врача и ответ пациента", words=None)
    assert audio.speaker_transcript([segment], [(0, 1, "A"), (1, 5, "B")]) == "Неизвестно: Вопрос врача и ответ пациента"


def test_regular_diarization_overlap_prevents_a_false_exclusive_assignment():
    regular = [(0, 1, "A"), (.2, .6, "B"), (.2, .6, "B")]
    regions = audio.overlapping_regions(regular)
    assert regions == [(.2, .6)]
    word = SimpleNamespace(start=0, end=1, word=" Одновременно")
    segment = SimpleNamespace(start=0, end=1, text="Одновременно", words=[word])
    assert audio.speaker_transcript([segment], [(0, 1, "A")], regions) == "Неизвестно: Одновременно"


def test_adjacent_turns_and_repeated_same_voice_are_not_overlapping_people():
    assert audio.overlapping_regions([(0, 1, "A"), (0, 1, "A"), (1, 2, "B")]) == []


@pytest.mark.parametrize("key,value", [("WHISPER_BEAM_SIZE", "zero"), ("WHISPER_BEAM_SIZE", "0"), ("WHISPER_BEAM_SIZE", "11"), ("WHISPER_HOTWORDS", "x" * 1001), ("DIARIZATION_NUM_SPEAKERS", "17")])
def test_bad_audio_settings_fail_before_loading_large_models(monkeypatch, key, value):
    monkeypatch.setenv(key, value)
    monkeypatch.setattr(audio, "whisper_model", lambda: pytest.fail("Must validate settings before loading a model"))
    with pytest.raises(RuntimeError):
        audio.transcribe(b"placeholder", ".wav")


def test_speaker_count_and_vocabulary_reach_models_without_forcing_default_count(monkeypatch):
    monkeypatch.setenv("DIARIZATION_BACKEND", "pyannote")
    monkeypatch.setenv("HF_TOKEN", "test-token")
    monkeypatch.setenv("WHISPER_HOTWORDS", "лозартан миллиграмм")
    monkeypatch.setenv("DIARIZATION_NUM_SPEAKERS", "3")
    captured = []

    def recognize(path, **options):
        captured.append(options)
        return iter([SimpleNamespace(start=0, end=1, text="Реплика", words=None)]), None

    def separate(waveform, **options):
        captured.append(options)
        return SimpleNamespace(exclusive_speaker_diarization=[(SimpleNamespace(start=0, end=1), "A")])

    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(transcribe=recognize))
    monkeypatch.setattr(audio, "diarization_audio", lambda path: "waveform")
    monkeypatch.setattr(audio, "diarization_pipeline", lambda: separate)
    audio.transcribe(b"placeholder", ".wav", num_speakers=2)
    assert captured[0]["hotwords"] == "лозартан миллиграмм"
    assert captured[1] == {"num_speakers": 2}  # The per-recording count overrides the server setting.
    captured.clear()
    monkeypatch.delenv("DIARIZATION_NUM_SPEAKERS")
    audio.transcribe(b"placeholder", ".wav")
    assert captured[1] == {}  # A third participant must remain possible by default.


@pytest.mark.parametrize("count,status", [(None, 200), ("2", 200), ("0", 422), ("17", 422), ("two", 422)])
def test_audio_api_validates_optional_participant_count(monkeypatch, count, status):
    from app import main

    calls = []
    def recognize(data, suffix, **options):
        calls.append(options)
        return "Говорящий 1: Учебный текст", None
    monkeypatch.setattr(main, "transcribe", recognize)
    response = TestClient(main.app).post("/api/transcribe", files={"file": ("demo.wav", b"placeholder", "audio/wav")}, data={} if count is None else {"num_speakers": count})
    assert response.status_code == status
    if status == 200:
        assert calls == [{"num_speakers": int(count) if count else None}]
    else:
        assert calls == []


@pytest.fixture(autouse=True)
def fictional_audio_samples(monkeypatch):
    monkeypatch.setenv("DIARIZATION_BACKEND", "pyannote")
    monkeypatch.setattr(audio, "recognition_audio", lambda path: (str(path), None))


def test_short_real_repetitions_are_not_classified_as_decoder_loop():
    assert not audio.pathological_repetition("Да, да, да. Я пришёл за результатами.")
    assert not audio.pathological_repetition("Нет, нет. Это не мой препарат.")
    assert audio.pathological_repetition(", ".join(["Да"] * 30))
    assert audio.pathological_repetition("да нет " * 10)


def test_decoder_loop_is_retried_once_and_cannot_be_saved(monkeypatch):
    from app import main
    calls = []
    def decode(*args, **options):
        calls.append(options)
        return iter([SimpleNamespace(start=0, end=2, text="Да, " * 100)]), None
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(transcribe=decode))
    monkeypatch.setattr(audio, "recognition_audio", lambda path: ("samples", 2.0))
    response = TestClient(main.app).post("/api/transcribe", files={"file": ("fixture.wav", b"fictional")})
    assert response.status_code == 503
    assert "зациклилось" in response.json()["detail"]
    assert len(calls) == 2
    assert calls[0]["max_new_tokens"] == 80
    assert calls[1]["beam_size"] == 1
    assert calls[1]["repetition_penalty"] > 1


def test_retry_can_recover_real_three_yes_words_without_deduplication(monkeypatch):
    calls = []
    def decode(*args, **options):
        calls.append(options)
        text = "Да, " * 30 if len(calls) == 1 else "Да, да, да. Я пришёл за результатами."
        return iter([SimpleNamespace(start=0, end=2, text=text)]), None
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(transcribe=decode))
    text, warning = audio.transcribe(b"fictional", ".wav")
    assert text == "Неизвестно: Да, да, да. Я пришёл за результатами."
    assert len(calls) == 2
    assert "повторное распознавание" in warning


def test_clean_decoding_does_not_retry_or_apply_repetition_penalty(monkeypatch):
    calls = []
    def decode(*args, **options):
        calls.append(options)
        return iter([SimpleNamespace(start=0, end=2, text="Да, да, да. Всё верно.")]), None
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(transcribe=decode))
    text, _ = audio.transcribe(b"fictional", ".wav")
    assert text.endswith("Да, да, да. Всё верно.")
    assert len(calls) == 1
    assert "repetition_penalty" not in calls[0]
    assert "no_repeat_ngram_size" not in calls[0]


def test_short_decode_hitting_token_budget_is_not_silently_truncated(monkeypatch):
    monkeypatch.setattr(audio, "recognition_audio", lambda path: ("samples", 1.0))
    segment = SimpleNamespace(start=0, end=1, text="Оборванная реплика", tokens=list(range(80)))
    monkeypatch.setattr(audio, "whisper_model", lambda: SimpleNamespace(transcribe=lambda *args, **kw: (iter([segment]), None)))
    with pytest.raises(RuntimeError, match="Текст не добавлен"):
        audio.transcribe(b"fictional", ".wav")


def test_parallel_preparation_and_recognition_load_only_one_model(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from functools import lru_cache
    from threading import Barrier, Event
    barrier = Barrier(4)
    loads = []
    @lru_cache(maxsize=1)
    def load():
        loads.append(True)
        Event().wait(0.05)
        return object()
    monkeypatch.setattr(audio, "_whisper_model", load)
    def run():
        barrier.wait()
        return audio.whisper_model()
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: run(), range(4)))
    assert len(loads) == 1
    assert all(result is results[0] for result in results)


def test_structured_sources_split_speakers_without_losing_text_or_offsets():
    words = [SimpleNamespace(start=i, end=i + 1, word=word, probability=.95)
             for i, word in enumerate([" Что", " беспокоит?", " Болит", " горло."])]
    segment = SimpleNamespace(start=0, end=4, text=" Что беспокоит? Болит горло.", words=words)
    parts = list(audio.attributed_segments([segment], [(0, 2, "A"), (2, 4, "B")]))
    assert [speaker for _, speaker in parts] == ["A", "B"]
    assert "".join(part.text for part, _ in parts) == segment.text
    assert [(part.start, part.end) for part, _ in parts] == [(0, 2), (2, 4)]
    assert parts[1][0].words == words[2:]
    sources = [audio.segment_source(part, str(i), speaker) for i, (part, speaker) in enumerate(parts)]
    assert [s["normalized_text"] for s in sources] == ["Что беспокоит?", "Болит горло."]


def test_structured_splitting_abstains_on_overlapping_voice_and_preserves_words():
    words = [SimpleNamespace(start=i, end=i+1, word=w) for i, w in enumerate([" Да,", " болит", " горло."])]
    segment = SimpleNamespace(start=0, end=3, text=" Да, болит горло.", words=words)
    parts = list(audio.attributed_segments([segment], [(0, 3, "A")], [(1, 2)]))
    assert [speaker for _, speaker in parts] == ["A", None, "A"]
    assert "".join(part.text for part, _ in parts) == segment.text


def test_structured_bad_word_alignment_never_reconstructs_or_drops_text():
    segment = SimpleNamespace(start=0, end=2, text="Аспирин не принимал.", words=[
        SimpleNamespace(start=0, end=1, word=" Аспирин"),
        SimpleNamespace(start=1, end=2, word=" принимал.")])
    parts = list(audio.attributed_segments([segment], [(0, 1, "A"), (1, 2, "B")]))
    assert parts == [(segment, None)]
