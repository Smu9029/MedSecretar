"""Optional local transcription. Audio is held in a temporary file only."""

import os
import logging
import re
import time
import math
import tempfile
import warnings
from collections import defaultdict
from functools import lru_cache
from hashlib import sha256
from importlib.metadata import version
from itertools import groupby
from pathlib import Path
from threading import Lock
from types import SimpleNamespace
from importlib.util import find_spec
from typing import NamedTuple

from .asr import decoder_profile, segment_source
from .medical_spelling import correct_medical_spelling

diarization_lock = Lock()
model_load_lock = Lock()
logger = logging.getLogger(__name__)


def diarization_backend() -> str:
    backend = os.getenv("DIARIZATION_BACKEND", "nemotron").strip().lower()
    if backend not in {"nemotron", "pyannote", "none"}:
        raise RuntimeError("DIARIZATION_BACKEND должен быть nemotron, pyannote или none")
    return backend


def diarization_features() -> dict:
    from .nemotron import MODEL
    backend = diarization_backend()
    if backend == "nemotron":
        installed = all(find_spec(name) is not None for name in ("transformers", "torch", "librosa"))
        model = os.getenv("NEMOTRON_MODEL", MODEL)
    elif backend == "pyannote":
        installed = find_spec("pyannote") is not None
        model = os.getenv("PYANNOTE_MODEL", "pyannote/speaker-diarization-community-1")
    else:
        installed, model = False, None
    status = "disabled" if backend == "none" else "not_installed" if not installed else "requires_token" if backend == "pyannote" and not os.getenv("HF_TOKEN") else "configured"
    return {"diarization": status == "configured", "diarization_status": status,
            "diarization_backend": backend, "diarization_model": model}


def _integer_setting(name: str, default: int | None, low: int, high: int) -> int | None:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise RuntimeError(f"Настройка {name} должна быть целым числом от {low} до {high}") from exc
    if not low <= value <= high:
        raise RuntimeError(f"Настройка {name} должна быть от {low} до {high}")
    return value


def transcription_options() -> dict:
    hotwords = os.getenv("WHISPER_HOTWORDS", "").strip()
    if len(hotwords) > 1000:
        raise RuntimeError("Словарь WHISPER_HOTWORDS должен быть не длиннее 1000 символов")
    return {
        "language": os.getenv("WHISPER_LANGUAGE", "ru"),
        "vad_filter": True,
        "vad_parameters": {"min_silence_duration_ms": 500},
        "word_timestamps": True,
        "beam_size": _integer_setting("WHISPER_BEAM_SIZE", 8, 1, 10),
        "temperature": 0,
        "condition_on_previous_text": False,
        "hotwords": hotwords or None,
    }


def whisper_model():
    # functools' cache alone permits concurrent cold misses and duplicate models.
    with model_load_lock:
        return _whisper_model()


@lru_cache(maxsize=1)
def _whisper_model():
    from faster_whisper import WhisperModel
    from faster_whisper.utils import download_model
    from huggingface_hub.errors import LocalEntryNotFoundError

    name = os.getenv("WHISPER_MODEL", "small")
    revision = os.getenv("WHISPER_MODEL_REVISION") or None
    if Path(name).is_dir():
        path = Path(name)
    else:
        try:
            # Reuse installed weights without a network freshness check.
            path = Path(download_model(name, revision=revision, local_files_only=True))
        except LocalEntryNotFoundError:
            path = Path(download_model(name, revision=revision))
    model = WhisperModel(str(path), device="auto", compute_type="int8")
    if path.parent.name == "snapshots":
        model.model_version = f"{name}@{path.name}"
    else:
        digest = sha256()
        with (path / "model.bin").open("rb") as weights:
            for chunk in iter(lambda: weights.read(1024 * 1024), b""):
                digest.update(chunk)
        model.model_version = f"sha256:{digest.hexdigest()}"
    return model


@lru_cache(maxsize=1)
def diarization_pipeline():
    # PyAV decodes our input. pyannote's optional TorchCodec file decoder is
    # unused, and its Linux ARM wheel currently requires a CUDA runtime.
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message=r"\ntorchcodec is not installed correctly", category=UserWarning, module=r"pyannote\.audio\.core\.io")
        from pyannote.audio import Pipeline

    return Pipeline.from_pretrained(
        os.getenv("PYANNOTE_MODEL", "pyannote/speaker-diarization-community-1"),
        token=os.environ["HF_TOKEN"],
    )


def diarization_audio(path: Path):
    import torch
    from faster_whisper.audio import decode_audio

    waveform = decode_audio(str(path), sampling_rate=16000)
    return {"waveform": torch.from_numpy(waveform).unsqueeze(0), "sample_rate": 16000}


def _covered_duration(ranges, start: float, end: float) -> float:
    """Union intervals so duplicate diarization regions never add confidence."""
    clipped = sorted((max(a, start), min(b, end)) for a, b in ranges if math.isfinite(a) and math.isfinite(b) and min(b, end) > max(a, start))
    total = 0.0
    last = start
    for a, b in clipped:
        total += max(0.0, b - max(a, last))
        last = max(last, b)
    return total


def _speaker_coverage(turns, start: float, end: float) -> dict[str, float]:
    ranges = defaultdict(list)
    for a, b, speaker in turns:
        ranges[speaker].append((a, b))
    return {speaker: duration for speaker, values in ranges.items() if (duration := _covered_duration(values, start, end)) > 0}


def overlapping_speaker(turns, start: float, end: float) -> str | None:
    """Abstain on weak or competing timing evidence, not a probability score."""
    if not math.isfinite(start) or not math.isfinite(end) or end <= start:
        return None
    ranked = sorted(_speaker_coverage(turns, start, end).items(), key=lambda item: item[1], reverse=True)
    if not ranked or ranked[0][1] < .5 * (end - start):
        return None
    if len(ranked) > 1 and ranked[1][1] >= .8 * ranked[0][1]:
        return None
    return ranked[0][0]


def overlapping_regions(turns) -> list[tuple[float, float]]:
    """Find simultaneous distinct voices from regular (non-exclusive) output."""
    events = []
    for start, end, speaker in turns:
        if math.isfinite(start) and math.isfinite(end) and end > start:
            events.extend(((start, speaker, 1), (end, speaker, -1)))
    active = defaultdict(int)
    result = []
    previous = 0.0
    for position, grouped in groupby(sorted(events), key=lambda event: event[0]):
        if len(active) > 1 and position > previous:
            if result and result[-1][1] == previous:
                result[-1] = (result[-1][0], position)
            else:
                result.append((previous, position))
        for _, speaker, delta in grouped:
            active[speaker] += delta
            if not active[speaker]:
                del active[speaker]
        previous = position
    return result


class SpeechUnit(NamedTuple):
    text: str
    start: float
    end: float
    speaker: str | None
    is_word: bool


def _attach_short_gaps(units: list[SpeechUnit], turns, overlaps) -> None:
    # Whisper can place a short lead-in just outside the speaker's interval.
    # Use the following voice only when the entire gap has no competing voice.
    max_gap = .8
    for speaker, group in groupby(range(len(units)), key=lambda index: units[index].speaker):
        if speaker is not None:
            continue
        indices = list(group)
        end = indices[-1] + 1
        if len(indices) > 2 or end == len(units):
            continue
        first = units[indices[0]]
        following = units[end]
        if not following.is_word or following.speaker is None or following.start - first.start > max_gap:
            continue
        if any(not unit.is_word or not first.start <= unit.start <= unit.end <= following.start
               for unit in units[indices[0]:end]):
            continue
        if indices[0]:
            previous = units[indices[0] - 1]
            if previous.speaker != following.speaker and first.start - previous.end < max_gap:
                continue
        coverage = _speaker_coverage(turns, first.start, following.start)
        if coverage.keys() - {following.speaker} or _covered_duration(overlaps, first.start, following.start):
            continue
        for index in indices:
            units[index] = units[index]._replace(speaker=following.speaker)


def speaker_transcript(items, turns=None, overlaps=()) -> str:
    if turns is None:
        return "\n".join(f"Неизвестно: {segment.text.strip()}" for segment in items if segment.text.strip())
    units: list[SpeechUnit] = []
    for segment in items:
        words = getattr(segment, "words", None)
        for unit in words or [segment]:
            text = (unit.word if words else unit.text).strip()
            if not text:
                continue
            speaker = overlapping_speaker(turns, unit.start, unit.end)
            if not words and len(_speaker_coverage(turns, unit.start, unit.end)) > 1:
                # Without word times a mixed segment cannot be safely split.
                speaker = None
            if unit.end > unit.start and _covered_duration(overlaps, unit.start, unit.end) >= .25 * (unit.end - unit.start):
                speaker = None
            units.append(SpeechUnit(text, unit.start, unit.end, speaker, bool(words)))
    _attach_short_gaps(units, turns, overlaps)
    speakers: dict[str, str] = {}
    lines = []
    for speaker, group in groupby(units, key=lambda unit: unit.speaker):
        label = "Неизвестно" if speaker is None else speakers.setdefault(speaker, f"Говорящий {len(speakers) + 1}")
        lines.append(f"{label}: " + " ".join(unit.text for unit in group))
    return "\n".join(lines)


def attributed_segments(items, turns, overlaps=()):
    """Keep raw characters and word times while joining cautious short lead-ins."""
    if turns is None:
        for segment in items:
            yield segment, None
        return
    units = []
    prepared = []
    for segment in items:
        words = getattr(segment, "words", None) or []
        aligned = []
        cursor = 0
        for word in words:
            token = word.word.strip()
            if not token:
                continue
            offset = cursor
            while offset < len(segment.text) and segment.text[offset].isspace():
                offset += 1
            if not segment.text.startswith(token, offset):
                aligned = []
                break
            end = offset + len(token)
            speaker = overlapping_speaker(turns, word.start, word.end)
            if _covered_duration(overlaps, word.start, word.end) > 0:
                speaker = None
            aligned.append((cursor, end, speaker, word))
            cursor = end
        if not aligned or segment.text[cursor:].strip():
            speaker = overlapping_speaker(turns, segment.start, segment.end)
            if len(_speaker_coverage(turns, segment.start, segment.end)) > 1 or _covered_duration(overlaps, segment.start, segment.end) > 0:
                speaker = None
            index = len(units)
            units.append(SpeechUnit(segment.text, segment.start, segment.end, speaker, False))
            prepared.append((segment, index, None))
            continue
        start = len(units)
        for left, right, speaker, word in aligned:
            units.append(SpeechUnit(segment.text[left:right], word.start, word.end, speaker, True))
        prepared.append((segment, start, aligned))
    _attach_short_gaps(units, turns, overlaps)
    for segment, start, aligned in prepared:
        if aligned is None:
            yield segment, units[start].speaker
            continue
        groups = []
        for index, (left, right, _, word) in enumerate(aligned):
            speaker = units[start + index].speaker
            if groups and groups[-1][2] == speaker:
                groups[-1][1] = right
                groups[-1][3].append(word)
            else:
                groups.append([left, right, speaker, [word]])
        groups[-1][1] = len(segment.text)
        for left, right, speaker, group_words in groups:
            yield SimpleNamespace(text=segment.text[left:right], start=group_words[0].start,
                                  end=group_words[-1].end, words=group_words), speaker


def recognition_audio(path):
    from faster_whisper.audio import decode_audio
    samples = decode_audio(str(path), sampling_rate=16000)
    return samples, len(samples) / 16000


def pathological_repetition(text: str) -> bool:
    """Reject long decoder loops; never shorten or rewrite a patient's words."""
    words = re.findall(r"[^\W_]+", text.casefold())
    for size in range(1, 5):
        streak = 0
        for index in range(size, len(words)):
            streak = streak + 1 if words[index] == words[index - size] else 0
            if streak + size >= max(12, size * 6):
                return True
    return False


class RepetitiveTranscription(RuntimeError):
    pass


def checked_decode(model, samples, options):
    segments, _ = model.transcribe(samples, **options)
    items = []
    try:
        for segment in segments:
            if pathological_repetition(segment.text):
                return None
            items.append(segment)
    finally:
        close = getattr(segments, "close", None)
        if close:
            close()
    if pathological_repetition(" ".join(segment.text for segment in items)):
        return None
    budget = options.get("max_new_tokens")
    if budget and sum(len(getattr(segment, "tokens", ())) for segment in items) >= budget:
        return None
    return items


def transcribe_details(data: bytes, suffix: str, *, num_speakers: int | None = None, profile_id: str | None = None, realtime: bool = False) -> dict:
    started = time.perf_counter()
    options = transcription_options()
    backend = diarization_backend()
    profile = None
    if profile_id is not None:
        profile = decoder_profile(profile_id, options["hotwords"] or "")
        if profile_id != "standard":
            options.update(language=profile["language"], hotwords=profile["hotwords"])
        else:
            profile["language"] = options["language"]
    if realtime:
        # Short live chunks cannot establish stable identities across a visit.
        options["word_timestamps"] = False
    count = num_speakers if num_speakers is not None else _integer_setting("DIARIZATION_NUM_SPEAKERS", None, 1, 16)
    if count is not None and (type(count) is not int or not 1 <= count <= 16):
        raise RuntimeError("Число говорящих должно быть целым числом от 1 до 16")
    try:
        model = whisper_model()
    except ImportError as exc:
        raise RuntimeError("Установите backend/requirements-audio.txt для распознавания речи") from exc
    except Exception as exc:
        raise RuntimeError("Не удалось загрузить локальную модель Whisper") from exc

    with tempfile.TemporaryDirectory(prefix="medsecretar-") as directory:
        audio_path = Path(directory) / ("recording" + suffix)
        audio_path.write_bytes(data)
        retry_used = False
        try:
            samples, duration = recognition_audio(audio_path)
            # A few seconds of speech must not generate the model's full 448-token
            # window. Leave generous room for fast Russian speech and timestamps.
            if duration is not None and duration <= 5 and not options["hotwords"]:
                options["max_new_tokens"] = max(80, math.ceil(duration * 32))
            items = checked_decode(model, samples, options)
            if items is None:
                retry_used = True
                retry_options = {
                    **options, "beam_size": 1, "best_of": 1, "hotwords": None,
                    "repetition_penalty": 1.15, "no_repeat_ngram_size": 8,
                }
                items = checked_decode(model, samples, retry_options)
            if items is None:
                raise RepetitiveTranscription("Распознавание зациклилось на повторах. Текст не добавлен. Повторите запись или запрос.")
        except RepetitiveTranscription:
            raise
        except Exception as exc:
            raise RuntimeError("Не удалось распознать аудио") from exc
        turns = None
        overlaps = []
        warning = None if realtime else "Разделение голосов отключено." if backend == "none" else "Разделение голосов недоступно: настройте HF_TOKEN и доступ к модели pyannote."
        token = os.getenv("HF_TOKEN")
        if backend == "nemotron" and not realtime:
            try:
                from .nemotron import separate
                with diarization_lock:
                    turns = separate(audio_path)
                overlaps = overlapping_regions(turns)
                warning = None
                if not turns:
                    warning = "Nemotron не нашёл голоса. Проверьте запись и распределите реплики вручную."
                if count is not None:
                    warning = (warning + " " if warning else "") + "Nemotron определяет число голосов автоматически (до 8); заданное число участников не фиксируется."
            except Exception:
                warning = "Не удалось разделить голоса Nemotron: проверьте requirements-diarization.txt и доступность локальных весов. Текст сохранён без назначения голосов."
        elif backend == "pyannote" and token and not realtime:
            try:
                with diarization_lock:
                    diarization = diarization_pipeline()(diarization_audio(audio_path), **({"num_speakers": count} if count is not None else {}))
                turns = [(turn.start, turn.end, speaker) for turn, speaker in diarization.exclusive_speaker_diarization]
                regular = getattr(diarization, "speaker_diarization", ())
                overlaps = overlapping_regions([(turn.start, turn.end, speaker) for turn, speaker in regular])
                warning = None
            except Exception:
                warning = "Не удалось разделить голоса: проверьте установку pyannote, HF_TOKEN и доступ к модели."
        if profile is None:
            result = {"transcript": correct_medical_spelling(speaker_transcript(items, turns, overlaps))}
        else:
            recording_digest = sha256(data).hexdigest()
            sources = []
            labels = {}
            for index, (segment, speaker) in enumerate(attributed_segments(items, turns, overlaps)):
                if not segment.text.strip():
                    continue
                label = "Неизвестно" if speaker is None else labels.setdefault(speaker, f"Говорящий {len(labels) + 1}")
                source_key = f"{recording_digest}/{segment.start}/{segment.end}/{segment.text}"
                segment_digest = sha256(source_key.encode()).hexdigest()[:24]
                sources.append(segment_source(segment, f"{segment_digest}-{index}", label))
            result = {
                "transcript": "\n".join(f"{source['speaker']}: {source['normalized_text']}" for source in sources),
                "segments": sources,
                "configuration": {
                    **profile,
                    "realtime": realtime,
                    "speaker_mode": "unassigned_live" if realtime else "acoustic",
                    "decode_retry": retry_used,
                    "audio_duration_seconds": duration,
                    "model_version": model.model_version,
                    "faster_whisper_version": version("faster-whisper"),
                    "ctranslate2_version": version("ctranslate2"),
                    "decoder_options": options,
                    "num_speakers": count,
                    "diarization_backend": backend,
                    "diarization_model": diarization_features()["diarization_model"] if turns is not None else None,
                },
            }
        if turns is not None and any(line.startswith("Неизвестно:") for line in result["transcript"].splitlines()):
            warning = (warning + " " if warning else "") + "Часть речи не удалось уверенно отнести к одному голосу, в том числе при перебиваниях. Такие фрагменты помечены «Неизвестно»; проверьте роли вручную."
        if retry_used:
            note = "Потребовалось повторное распознавание. Проверьте текст записи."
            warning = f"{warning} {note}" if warning else note
        result["warning"] = warning
        logger.info("ASR finished: profile=%s audio_seconds=%s elapsed_seconds=%.2f retry=%s", profile_id or "legacy", duration, time.perf_counter() - started, retry_used)
        return result


def transcribe(data: bytes, suffix: str, *, num_speakers: int | None = None) -> tuple[str, str | None]:
    result = transcribe_details(data, suffix, num_speakers=num_speakers)
    return result["transcript"], result["warning"]
