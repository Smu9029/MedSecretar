"""Run the production audio pipeline and save its intermediate results locally.

Example (from backend): python -m scripts.evaluate_audio sample.wav --output result.json
Optional dependencies and models are the same as for /api/transcribe.
"""

import argparse
import asyncio
from dataclasses import asdict
import json
import os
from pathlib import Path
import time
from unittest.mock import patch

from app import audio
from app import nemotron
from app.speakers import analyze_roles


def evaluate(path: Path, count: int | None, include_roles: bool) -> dict:
    observed = {}
    original_model = audio.whisper_model
    original_pipeline = audio.diarization_pipeline
    original_nemotron = nemotron.separate

    class ObservedModel:
        def transcribe(self, *args, **options):
            observed["recognition_options"] = options
            segments, info = original_model().transcribe(*args, **options)
            segments = list(segments)
            observed["segments"] = [asdict(segment) for segment in segments]
            return iter(segments), info

    def separate(waveform, **options):
        observed["diarization_options"] = options
        result = original_pipeline()(waveform, **options)
        for name in ("speaker_diarization", "exclusive_speaker_diarization"):
            observed[name] = [[turn.start, turn.end, speaker] for turn, speaker in getattr(result, name)]
        return result

    def separate_nemotron(path):
        turns = original_nemotron(path)
        observed["speaker_diarization"] = [list(turn) for turn in turns]
        return turns

    started = time.monotonic()
    # Instrument this standalone process, preserving the production processing path.
    with patch.object(audio, "whisper_model", lambda: ObservedModel()), patch.object(audio, "diarization_pipeline", lambda: separate), patch.object(nemotron, "separate", separate_nemotron):
        transcript, warning = audio.transcribe(path.read_bytes(), path.suffix.lower(), num_speakers=count)
    observed.update({
        "audio_file": path.name,
        "whisper_model": os.getenv("WHISPER_MODEL", "small"),
        "diarization_backend": audio.diarization_backend(),
        "diarization_model": audio.diarization_features()["diarization_model"],
        "audio_seconds_elapsed": round(time.monotonic() - started, 2),
        "transcript": transcript,
        "warning": warning,
    })
    if include_roles:
        observed["roles"] = asyncio.run(analyze_roles(transcript)).model_dump()
    return observed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--num-speakers", type=int, choices=range(1, 17))
    parser.add_argument("--roles", action="store_true", help="Also request unconfirmed role proposals from Ollama")
    args = parser.parse_args()
    result = evaluate(args.audio, args.num_speakers, args.roles)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"result_file": str(args.output), "audio_seconds_elapsed": result["audio_seconds_elapsed"], "warning": result["warning"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
