"""Extract only facts whose source is present verbatim in the transcript."""

import os
import re

import httpx

from .models import Draft, ExtractionResult, Fact
from .speakers import attribute_draft, fact_attribution, transcript_turns

FIELDS = ("complaints", "duration", "temperature", "medications", "anamnesis")


def speaker_of(transcript: str, source: str) -> str:
    return fact_attribution(transcript, source)[0]


def verified(draft: Draft, transcript: str) -> Draft:
    """Reject unsupported model output instead of presenting it to a doctor."""
    data: dict[str, list[Fact]] = {}
    for field in FIELDS:
        data[field] = []
        for fact in getattr(draft, field):
            if fact.source not in transcript or fact.source.strip().rstrip(":").casefold() in {turn.label.casefold() for turn in transcript_turns(transcript) if turn.label}:
                continue
            data[field].append(fact.model_copy(update={"speaker": speaker_of(transcript, fact.source), "edited": False}))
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
    # This fallback abstains on uncertain clauses; it is not a general NLP parser.
    # Inspect the whole sentence before matching individual keywords.
    uncertain = re.compile(
        r"\b(?:не|нет|без|отрица\w*|отсутств\w*|исключ\w*|возможно|если|мам\w*|матер\w*|отц\w*|пап\w*|родствен\w*)\b",
        re.IGNORECASE,
    )
    seen = {field: set() for field in FIELDS}
    for turn in transcript_turns(transcript):
        for sentence in re.split(r"(?<=[.!?;])\s+|\n", turn.text):
            if "?" in sentence or uncertain.search(sentence):
                continue
            for field, specs in patterns.items():
                for pattern, normalized in specs:
                    for match in re.finditer(pattern, sentence, re.IGNORECASE):
                        source = match.group(0)
                        value = normalized or source
                        role, label = fact_attribution(transcript, source)
                        key = (value, role, label)
                        if key not in seen[field]:
                            seen[field].add(key)
                            data[field].append(Fact(value=value, source=source, speaker=role, speaker_label=label))
            for temperature in re.finditer(r"\bтемператур[аы]\s*(?:около|до|поднялась до)?\s*(\d{2}(?:[,.]\d)?)\b", sentence, re.IGNORECASE):
                source = temperature.group(0)
                value = float(temperature.group(1).replace(",", "."))
                if not 30 <= value <= 45:
                    continue
                data["temperature"].append(Fact(value=f"{value:g} °C", source=source, speaker=speaker_of(transcript, source)))
                if value >= 37.2:
                    data["complaints"].append(Fact(value="повышенная температура", source=source, speaker=speaker_of(transcript, source)))
    return Draft(**data)


async def extract(transcript: str, speaker_roles=None) -> ExtractionResult:
    model = os.getenv("OLLAMA_MODEL")
    if not model:
        return ExtractionResult(
            draft=attribute_draft(rule_extract(transcript), transcript, speaker_roles), mode="rules",
            warning="Ограниченный разбор по правилам: модель не настроена. Анамнез и сложные формулировки могут быть пропущены.",
        )
    prompt = (
        "Извлеки только явно произнесённые факты. Не ставь диагноз и не добавляй догадок. "
        "Верни JSON с массивами complaints, duration, temperature, medications, anamnesis. "
        "Каждый элемент: value (краткое значение), source (точная непрерывная цитата из текста), speaker (unknown). "
        "Различай отрицания, вопросы, сведения о родственниках и факты о пациенте. Не превращай вопрос в утверждение. "
        "Цитата должна подтверждать значение, а не просто упоминать тему. Если фактов нет, верни пустой массив. Текст:\n" + transcript
    )
    try:
        async with httpx.AsyncClient(timeout=120) as client:
            response = await client.post(
                os.getenv("OLLAMA_URL", "http://localhost:11434") + "/api/generate",
                json={"model": model, "prompt": prompt, "stream": False, "format": Draft.model_json_schema(), "options": {"temperature": 0}},
            )
            response.raise_for_status()
            draft = attribute_draft(verified(Draft.model_validate_json(response.json()["response"]), transcript), transcript, speaker_roles)
            return ExtractionResult(draft=draft, mode="ollama", model=model)
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        # Keep a usable draft if the local model is unavailable.
        return ExtractionResult(
            draft=attribute_draft(rule_extract(transcript), transcript, speaker_roles), mode="rules", model=model,
            warning="Модель недоступна или вернула неверный ответ. Использован ограниченный разбор по правилам; проверьте полноту фактов.",
        )
