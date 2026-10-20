"""Optional local transcription. Audio is held in a temporary file only."""

import os
import math
import tempfile
import warnings
from collections import defaultdict
from functools import lru_cache
from itertools import groupby
from pathlib import Path
from threading import Lock

diarization_lock = Lock()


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
        "word_timestamps": bool(os.getenv("HF_TOKEN")),
        "beam_size": _integer_setting("WHISPER_BEAM_SIZE", 8, 1, 10),
        "temperature": 0,
        "condition_on_previous_text": False,
        "hotwords": hotwords or None,
    }


@lru_cache(maxsize=1)
def whisper_model():
    from faster_whisper import WhisperModel

    return WhisperModel(os.getenv("WHISPER_MODEL", "small"), device="auto", compute_type="int8")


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


def speaker_transcript(items, turns=None, overlaps=()) -> str:
    if turns is None:
        return "\n".join(f"Неизвестно: {segment.text.strip()}" for segment in items if segment.text.strip())
    speakers: dict[str, str] = {}
    lines: list[tuple[str, str]] = []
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
            label = "Неизвестно"
            if speaker is not None:
                if speaker not in speakers:
                    speakers[speaker] = f"Говорящий {len(speakers) + 1}"
                label = speakers[speaker]
            if lines and lines[-1][0] == label:
                lines[-1] = (label, lines[-1][1] + " " + text)
            else:
                lines.append((label, text))
    return "\n".join(f"{label}: {text}" for label, text in lines)


def transcribe(data: bytes, suffix: str, *, num_speakers: int | None = None) -> tuple[str, str | None]:
    options = transcription_options()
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
        try:
            segments, _ = model.transcribe(str(audio_path), **options)
            items = list(segments)
        except Exception as exc:
            raise RuntimeError("Не удалось распознать аудио") from exc
        turns = None
        overlaps = []
        warning = "Разделение голосов недоступно: настройте HF_TOKEN и доступ к модели pyannote."
        token = os.getenv("HF_TOKEN")
        if token:
            try:
                with diarization_lock:
                    diarization = diarization_pipeline()(diarization_audio(audio_path), **({"num_speakers": count} if count is not None else {}))
                turns = [(turn.start, turn.end, speaker) for turn, speaker in diarization.exclusive_speaker_diarization]
                regular = getattr(diarization, "speaker_diarization", ())
                overlaps = overlapping_regions([(turn.start, turn.end, speaker) for turn, speaker in regular])
                warning = None
            except Exception:
                warning = "Не удалось разделить голоса: проверьте установку pyannote, HF_TOKEN и доступ к модели."
        transcript = speaker_transcript(items, turns, overlaps)
        if turns is not None and any(line.startswith("Неизвестно:") for line in transcript.splitlines()):
            warning = "Часть речи не удалось уверенно отнести к одному голосу, в том числе при перебиваниях. Такие фрагменты помечены «Неизвестно»; проверьте роли вручную."
        return transcript, warning
