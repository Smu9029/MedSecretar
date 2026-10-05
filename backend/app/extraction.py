"""Extract only facts whose source is present verbatim in the transcript."""

import os
import re

import httpx

from .models import Draft, Fact

FIELDS = ("complaints", "duration", "temperature", "medications", "anamnesis")


def speaker_of(transcript: str, source: str) -> str:
    speakers: set[str] = set()
    for match in re.finditer(re.escape(source), transcript):
        line_start = transcript.rfind("\n", 0, match.start()) + 1
        prefix = transcript[line_start:match.start()].lower()
        if re.match(r"\s*(пациент|patient)\s*:", prefix):
            speakers.add("patient")
        elif re.match(r"\s*(врач|doctor)\s*:", prefix):
            speakers.add("doctor")
        else:
            speakers.add("unknown")
    return next(iter(speakers)) if len(speakers) == 1 else "unknown"


def verified(draft: Draft, transcript: str) -> Draft:
    """Reject unsupported model output instead of presenting it to a doctor."""
    data: dict[str, list[Fact]] = {}
    for field in FIELDS:
        data[field] = []
        for fact in getattr(draft, field):
            if fact.source not in transcript:
                continue
            data[field].append(fact.model_copy(update={"speaker": speaker_of(transcript, fact.source)}))
    return Draft(**data)


def rule_extract(transcript: str) -> Draft:
    """Small deterministic fallback for a local demo; intentionally conservative."""
    data: dict[str, list[Fact]] = {field: [] for field in FIELDS}
    patterns = {
        "complaints": [
            (r"\bболит\s+горло\b|\bболь\s+в\s+горле\b", "боль в горле"),
            (r"\bкашель\b", "кашель"),
            (r"\bнасморк\b", "насморк"),
            (r"\bголовн(?:ая|ые)\s+бол(?:ь|и)\b", "головная боль"),
        ],
        "duration": [(r"\b(?:первый|второй|третий|четв[её]ртый|пятый|\d+)[ -](?:й|ий|ый)?\s*день\b|\b\d+\s+дн(?:я|ей)\b", None)],
        "medications": [(r"\bпарацетамол[а-я]*\b", "парацетамол"), (r"\bибупрофен[а-я]*\b", "ибупрофен")],
    }
    for field, specs in patterns.items():
        for pattern, normalized in specs:
            match = re.search(pattern, transcript, re.IGNORECASE)
            if match:
                source = match.group(0)
                value = normalized or source
                data[field].append(Fact(value=value, source=source, speaker=speaker_of(transcript, source)))
    temperature = re.search(r"\bтемператур[аы]\s*(?:около|до|поднялась до)?\s*(\d{2}(?:[,.]\d)?)\b", transcript, re.IGNORECASE)
    if temperature:
        source = temperature.group(0)
        value = float(temperature.group(1).replace(",", "."))
        data["temperature"].append(Fact(value=f"{value:g} °C", source=source, speaker=speaker_of(transcript, source)))
        if value >= 37.2:
            data["complaints"].append(Fact(value="повышенная температура", source=source, speaker=speaker_of(transcript, source)))
    return Draft(**data)


async def extract(transcript: str) -> Draft:
    model = os.getenv("OLLAMA_MODEL")
    if not model:
        return rule_extract(transcript)
    prompt = (
        "Извлеки только явно произнесённые факты. Не ставь диагноз и не добавляй догадок. "
        "Верни JSON с массивами complaints, duration, temperature, medications, anamnesis. "
        "Каждый элемент: value (краткое значение), source (точная непрерывная цитата из текста), speaker (unknown). "
        "Если фактов нет, верни пустой массив. Текст:\n" + transcript
    )
    try:
        async with httpx.AsyncClient(timeout=120) as client:
            response = await client.post(
                os.getenv("OLLAMA_URL", "http://localhost:11434") + "/api/generate",
                json={"model": model, "prompt": prompt, "stream": False, "format": "json"},
            )
            response.raise_for_status()
            return verified(Draft.model_validate_json(response.json()["response"]), transcript)
    except (httpx.HTTPError, ValueError, KeyError):
        # Keep a usable draft if the local model is unavailable.
        return rule_extract(transcript)
