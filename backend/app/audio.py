"""Optional local transcription. Audio is held in a temporary file only."""

import os
import tempfile
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def whisper_model():
    from faster_whisper import WhisperModel

    return WhisperModel(os.getenv("WHISPER_MODEL", "small"), device="auto", compute_type="int8")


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
            segments, _ = model.transcribe(str(audio_path), language=os.getenv("WHISPER_LANGUAGE", "ru"), vad_filter=True)
            items = list(segments)
        except Exception as exc:
            raise RuntimeError("Не удалось распознать аудио") from exc
        labels: list[str] = ["Неизвестно"] * len(items)
        warning = None
        token = os.getenv("HF_TOKEN")
        if token:
            try:
                from pyannote.audio import Pipeline

                pipeline = Pipeline.from_pretrained(os.getenv("PYANNOTE_MODEL", "pyannote/speaker-diarization-community-1"), token=token)
                diarization = pipeline(str(audio_path))
                turns = [(turn.start, turn.end, speaker) for turn, speaker in diarization.speaker_diarization]
                speakers: dict[str, str] = {}
                for index, segment in enumerate(items):
                    if turns:
                        speaker = max(turns, key=lambda turn: max(0, min(turn[1], segment.end) - max(turn[0], segment.start)))[2]
                        if speaker not in speakers:
                            speakers[speaker] = f"Говорящий {len(speakers) + 1}"
                        labels[index] = speakers[speaker]
            except Exception:
                warning = "Роли говорящих не определены: проверьте настройки pyannote и расшифровку вручную."
        transcript = "\n".join(f"{label}: {segment.text.strip()}" for label, segment in zip(labels, items) if segment.text.strip())
        return transcript, warning
