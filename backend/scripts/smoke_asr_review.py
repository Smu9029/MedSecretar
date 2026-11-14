"""Exercise authenticated recognition, review and source lookup with a fictional WAV."""

import argparse
from contextlib import ExitStack
import os
from pathlib import Path
import tempfile
from uuid import uuid4

from fastapi.testclient import TestClient


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path, help="Generated reviewed.wav from the fictional smoke manifest")
    args = parser.parse_args()
    with ExitStack() as stack:
        directory = stack.enter_context(tempfile.TemporaryDirectory(prefix="medsecretar-asr-smoke-"))
        os.environ.update(
            PRIEM_DATA_DIR=directory, DATABASE_URL="sqlite:///" + (Path(directory) / "engine.db").as_posix(),
            PRIEM_PASSWORD=uuid4().hex, OLLAMA_MODEL="", HF_TOKEN="",
        )
        from app.integrated import app
        from app.db import engine

        stack.callback(engine.dispose)
        with TestClient(app, headers={"X-Requested-With": "priem"}) as client:
            def request(method, path, **kwargs):
                response = client.request(method, "/workspace/api" + path, **kwargs)
                response.raise_for_status()
                return response.json()

            request("POST", "/auth/login", json={"username": "doctor", "password": os.environ["PRIEM_PASSWORD"]})
            patient = request("POST", "/patients", json={"name": "Вымышленный пациент"})
            visit = request("POST", "/encounters", json={"patient_id": patient["id"]})
            base = f"/encounters/{visit['id']}"
            key = str(uuid4())
            result = request(
                "POST", base + "/asr",
                data={"input_version": visit["input_version"], "request_id": key, "profile_id": "pulmonology"},
                files={"file": (args.audio.name, args.audio.read_bytes(), "audio/wav")},
            )
            first = result["segments"][0]
            assert first["raw_text"].strip() == first["normalized_text"]
            saved = request("PUT", f"{base}/asr/{key}/review", json={"input_version": visit["input_version"]})
            assert saved["input_version"] == visit["input_version"] + 1
            confirmed = request("GET", base + "/asr/latest")
            assert confirmed["status"] == "confirmed"
            assert confirmed["segments"][0]["raw_text"] == first["raw_text"]
            result = request("POST", base + "/medical", json={"expected_input_version": saved["input_version"]})
            assert result["record"]["transcript"] and not result["stale"]
            ref = next(ref for ref in result["source_refs"] if ref["quote"].casefold() == "болит горло")
            segment = next(segment for segment in confirmed["segments"] if segment["segment_id"] == ref["segment_id"])
            raw = segment["raw_text"].encode("utf-16-le")
            assert raw[ref["start"] * 2:ref["end"] * 2].decode("utf-16-le") == ref["quote"]
            print("Authenticated WAV → original segments → confirmed version → medical review")


if __name__ == "__main__":
    main()
