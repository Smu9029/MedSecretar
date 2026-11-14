"""Compare local ASR configurations on the same held-out WAV files."""

import argparse
from collections import Counter
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import re
import tracemalloc
from time import perf_counter
import wave

from app import audio
from app.asr import vocabulary

CATEGORIES = ("term", "drug", "investigation", "dose", "negation")
NUMBERS = r"\d+(?:\.\d+)?"
DOSE = re.compile(
    rf"\b{NUMBERS}(?: (?:мг|мкг|раз в сутки))?\b|\b(?:мг|мкг)\b"
)
NEGATION = re.compile(r"\b(?:не [а-я]+|не \d+(?:\.\d+)?|нет|отрица\w*)\b")
NUMBER_WORDS = {
    "ноль целых пять десятых": "0.5", "двадцать пять": "25", "пятнадцать": "15",
    "десять": "10", "пять": "5", "четыре": "4", "три": "3", "два": "2", "один": "1",
}


def tokens(text: str) -> list[str]:
    return re.findall(r"\d+(?:[.,]\d+)?|[^\W\d_]+", text.casefold().replace("ё", "е"))


def numeric_form(text: str) -> str:
    text = re.sub(r"(?<=\d),(?=\d)", ".", text)
    text = re.sub(r"\b(?:" + "|".join(NUMBER_WORDS) + r")\b", lambda m: NUMBER_WORDS[m.group()], text)
    text = re.sub(r"\bмиллиграмм\w*\b", "мг", text)
    return re.sub(r"\bмикрограмм\w*\b", "мкг", text)


def edits(reference, hypothesis) -> dict:
    # Retain the edit breakdown while bounding memory to one row.
    previous = [(j, 0, 0, j) for j in range(len(hypothesis) + 1)]
    for i, ref in enumerate(reference, 1):
        row = [(i, 0, i, 0)]
        for j, hyp in enumerate(hypothesis, 1):
            cost, sub, delete, insert = previous[j - 1]
            if ref == hyp:
                row.append((cost, sub, delete, insert))
                continue
            deletion = previous[j]
            insertion = row[-1]
            row.append(min(
                (cost + 1, sub + 1, delete, insert),
                (deletion[0] + 1, deletion[1], deletion[2] + 1, deletion[3]),
                (insertion[0] + 1, insertion[1], insertion[2], insertion[3] + 1),
                key=lambda item: item[0],
            ))
        previous = row
    cost, sub, delete, insert = previous[-1]
    return dict(reference=len(reference), errors=cost, substitutions=sub, deletions=delete, insertions=insert)


def term_metrics(sample, reference, hypothesis, lexicon):
    result = {}
    for category in CATEGORIES:
        phrases = set(lexicon[category])
        ref, hyp = reference, hypothesis
        if category in ("dose", "negation"):
            ref, hyp = numeric_form(ref), numeric_form(hyp)
            phrases = {numeric_form(phrase) for phrase in phrases}
            pattern = DOSE if category == "dose" else NEGATION
            for text in (ref, hyp):
                phrases.update(match.group() for match in pattern.finditer(text))
        expected, observed = Counter(), Counter()
        for phrase in phrases:
            pattern = rf"(?<!\w){re.escape(phrase)}(?!\w)"
            expected[phrase] = len(re.findall(pattern, ref))
            observed[phrase] = len(re.findall(pattern, hyp))
        result[category] = {
            "tp": sum((expected & observed).values()),
            "fn": sum((expected - observed).values()),
            "fp": sum((observed - expected).values()),
            "reference_targets": sample["targets"].get(category, []),
            "missing": sorted((expected - observed).elements()),
            "unexpected": sorted((observed - expected).elements()),
        }
    return result


def summarize(samples):
    totals = {}
    for metric in ("wer", "cer"):
        counts = Counter()
        for sample in samples:
            counts.update(sample[metric])
        totals[metric] = {**counts, "rate": counts["errors"] / counts["reference"] if counts["reference"] else None}
    for category in CATEGORIES:
        tp, fn, fp = (sum(sample["terms"][category][key] for sample in samples) for key in ("tp", "fn", "fp"))
        totals[category] = dict(tp=tp, fn=fn, fp=fp, precision=tp / (tp + fp) if tp + fp else None, recall=tp / (tp + fn) if tp + fn else None)
    return totals


def evaluate(manifest, directory, mode):
    audio.whisper_model.cache_clear()
    lexicon = {category: set() for category in CATEGORIES}
    for sample in manifest["samples"]:
        for category, phrases in sample["targets"].items():
            lexicon[category].update(" ".join(tokens(phrase)) for phrase in phrases)
    results = []
    tracemalloc.start()
    start = perf_counter()
    model = audio.whisper_model()
    load_seconds = perf_counter() - start
    for sample in manifest["samples"]:
        path = directory / (sample["id"] + ".wav")
        data = path.read_bytes()
        with wave.open(str(path), "rb") as wav:
            duration = wav.getnframes() / wav.getframerate()
        start = perf_counter()
        result = audio.transcribe_details(data, ".wav", profile_id=sample["profile"] if mode == "profile" else None)
        elapsed = perf_counter() - start
        raw = (
            " ".join(segment["raw_text"] for segment in result["segments"])
            if mode == "profile"
            else " ".join(line.removeprefix("Неизвестно: ") for line in result["transcript"].splitlines())
        )
        reference = " ".join(tokens(" ".join(sample["turns"])))
        hypothesis = " ".join(tokens(raw))
        results.append({
            "id": sample["id"], "profile": sample["profile"], "condition": sample["condition"],
            "reference": reference, "hypothesis": hypothesis,
            "wer": edits(reference.split(), hypothesis.split()),
            "cer": edits(reference, hypothesis),
            "terms": term_metrics(sample, reference, hypothesis, lexicon),
            "audio_sha256": hashlib.sha256(data).hexdigest(),
            "audio_seconds": duration, "inference_seconds": elapsed,
        })
    _, peak_python = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    return {
        "mode": mode, "model_version": model.model_version, "whisper_model": os.getenv("WHISPER_MODEL", "small"),
        "beam_size": audio.transcription_options()["beam_size"],
        "legacy_hotwords": audio.transcription_options()["hotwords"],
        "vocabulary_version": vocabulary().vocabulary_version if mode == "profile" else None,
        "totals": summarize(results),
        "by_specialty": {key: summarize([s for s in results if s["profile"] == key]) for key in sorted({s["profile"] for s in results})},
        "by_condition": {key: summarize([s for s in results if s["condition"] == key]) for key in sorted({s["condition"] for s in results})},
        "model_load_seconds": load_seconds,
        "peak_python_bytes": peak_python,
        "inference_seconds": sum(s["inference_seconds"] for s in results),
        "samples": results,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--mode", choices=("baseline", "profile", "compare"), default="compare")
    args = parser.parse_args()
    if os.getenv("HF_TOKEN"):
        parser.error("Unset HF_TOKEN to compare recognition without diarization")
    manifest = json.loads(args.manifest.read_bytes())
    modes = ("baseline", "profile") if args.mode == "compare" else (args.mode,)
    report = {
        "evaluation_version": manifest["version"],
        "manifest_sha256": hashlib.sha256(args.manifest.read_bytes()).hexdigest(),
        "platform": platform.platform(),
        "python": platform.python_version(),
        "packages": {package: importlib.metadata.version(package) for package in ("faster-whisper", "ctranslate2", "onnxruntime")},
        "runs": [evaluate(manifest, args.directory, mode) for mode in modes],
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
