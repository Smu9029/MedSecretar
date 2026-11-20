"""Versioned decoder hints and source ranges shared by batch and future streaming ASR."""

import re
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .medical_spelling import correct_medical_spelling, spelling_corrections

MAX_HOTWORDS = 600
SPECIALTY_BUDGET = 320
REVIEW_SCORE = 0.55


class Specialty(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    title: str = Field(min_length=1, max_length=80)
    terms: tuple[str, ...] = Field(min_length=1, max_length=64)

    @field_validator("terms")
    @classmethod
    def clean_terms(cls, terms):
        if any(not term or term != " ".join(term.split()) or len(term) > 80 for term in terms):
            raise ValueError("Expected short, nonempty, single-line terms")
        return terms


class Vocabulary(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    schema_version: Literal[1]
    vocabulary_version: str = Field(pattern=r"^[a-z0-9-]{1,40}$")
    language: Literal["ru"]
    general: tuple[str, ...] = Field(min_length=1, max_length=64)
    specialties: dict[str, Specialty]

    @field_validator("general")
    @classmethod
    def clean_general(cls, terms):
        return Specialty.clean_terms(terms)


@lru_cache(maxsize=1)
def vocabulary() -> Vocabulary:
    return Vocabulary.model_validate_json(Path(__file__).with_name("asr_profiles.json").read_bytes())


def profile_catalog() -> list[dict]:
    config = vocabulary()
    return [{"id": "standard", "title": "Обычный", "language": config.language, "vocabulary_version": None}] + [
        {"id": key, "title": title, "language": config.language, "vocabulary_version": config.vocabulary_version}
        for key, title in [("general", "Общий"), *((key, item.title) for key, item in config.specialties.items())]
    ]


def _bounded_terms(terms, budget: int) -> list[str]:
    selected, seen = [], set()
    for term in terms:
        key = term.casefold()
        cost = len(term) + bool(selected)
        if key not in seen and cost <= budget:
            selected.append(term)
            seen.add(key)
            budget -= cost
    return selected


def decoder_profile(profile_id: str, operator_hints: str) -> dict:
    config = vocabulary()
    if profile_id == "standard":
        return {
            "profile_id": "standard", "language": config.language,
            "vocabulary_version": None, "hotwords": operator_hints,
            "max_hotwords_chars": 1000,
        }
    specialty = config.specialties.get(profile_id)
    if specialty is None and profile_id != "general":
        raise ValueError("Неизвестный профиль распознавания")
    specific = _bounded_terms(specialty.terms, SPECIALTY_BUDGET) if specialty else []
    # Prioritize specialty terms; shared context fills the remaining budget.
    terms = _bounded_terms([*specific, *config.general, *([operator_hints] if operator_hints else [])], MAX_HOTWORDS)
    return {
        "profile_id": profile_id,
        "language": config.language,
        "vocabulary_version": config.vocabulary_version,
        "hotwords": " ".join(terms),
        "max_hotwords_chars": MAX_HOTWORDS,
    }


def utf16_offset(text: str, offset: int) -> int:
    return len(text[:offset].encode("utf-16-le")) // 2


def segment_source(segment, segment_id: str, speaker: str) -> dict:
    raw = segment.text
    start = len(raw) - len(raw.lstrip())
    end = max(start, len(raw.rstrip()))
    clarification = []
    cursor = 0
    for word in getattr(segment, "words", None) or ():
        token = word.word.strip()
        if not token:
            continue
        match = cursor
        while match < len(raw) and raw[match].isspace():
            match += 1
        if not raw.startswith(token, match):
            # Later repetitions cannot be safely aligned if the sequence diverged.
            break
        cursor = match + len(token)
        score = getattr(word, "probability", None)
        if score is not None and 0 <= score < REVIEW_SCORE and re.search(r"\w", token):
            clarification.append({
                "category": "clarification",
                "segment_id": segment_id,
                "start": utf16_offset(raw, match),
                "end": utf16_offset(raw, cursor),
                "quote": token,
                "reason": "low_decoder_score",
                "status": "pending",
            })
            if len(clarification) == 8:
                break
    return {
        "segment_id": segment_id,
        "raw_text": raw,
        "normalized_text": correct_medical_spelling(raw[start:end]),
        "normalizations": [
            {**edit, "start": utf16_offset(raw, edit["start"]),
             "end": utf16_offset(raw, edit["end"]), "source": "medical_dictionary"}
            for edit in spelling_corrections(raw)
        ],
        "source": {"start": utf16_offset(raw, start), "end": utf16_offset(raw, end)},
        "speaker": speaker,
        "start_ms": round(segment.start * 1000),
        "end_ms": round(segment.end * 1000),
        "clarifications": clarification,
    }
