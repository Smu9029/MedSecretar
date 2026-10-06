"""Optional local transcription. Audio is held in a temporary file only."""

import os
import tempfile
import warnings
from functools import lru_cache
from pathlib import Path
from threading import Lock

diarization_lock = Lock()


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


def overlapping_speaker(turns, start: float, end: float) -> str | None:
    """Match only speech that actually overlaps the transcription segment."""
    overlap: dict[str, float] = {}
    for turn_start, turn_end, speaker in turns:
        duration = max(0, min(turn_end, end) - max(turn_start, start))
        if duration:
            overlap[speaker] = overlap.get(speaker, 0) + duration
    return max(overlap, key=overlap.get) if overlap else None


def speaker_transcript(items, turns=None) -> str:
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


def transcribe(data: bytes, suffix: str) -> tuple[str, str | None]:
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
            segments, _ = model.transcribe(str(audio_path), language=os.getenv("WHISPER_LANGUAGE", "ru"), vad_filter=True, word_timestamps=bool(os.getenv("HF_TOKEN")))
            items = list(segments)
        except Exception as exc:
            raise RuntimeError("Не удалось распознать аудио") from exc
        turns = None
        warning = "Разделение голосов недоступно: настройте HF_TOKEN и доступ к модели pyannote."
        token = os.getenv("HF_TOKEN")
        if token:
            try:
                with diarization_lock:
                    diarization = diarization_pipeline()(diarization_audio(audio_path))
                turns = [(turn.start, turn.end, speaker) for turn, speaker in diarization.exclusive_speaker_diarization]
                warning = None
            except Exception:
                warning = "Не удалось разделить голоса: проверьте установку pyannote, HF_TOKEN и доступ к модели."
        transcript = speaker_transcript(items, turns)
        return transcript, warning
