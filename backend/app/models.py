from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator

SpeakerRole = Literal["doctor", "patient", "unknown"]


class SpeakerAssignment(BaseModel):
    role: SpeakerRole = "unknown"
    evidence: list[str] = Field(default_factory=list, max_length=3)
    confirmed: bool = False
    origin: Literal["model", "manual", "label"] = "manual"


class Fact(BaseModel):
    value: str = Field(min_length=1, max_length=500)
    source: str = Field(min_length=1, max_length=1000)
    speaker: SpeakerRole = "unknown"
    speaker_label: str | None = Field(default=None, max_length=100)
    edited: bool = False

    @field_validator("value", "source")
    @classmethod
    def nonblank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Значение и источник не могут состоять из пробелов")
        return value


class Draft(BaseModel):
    complaints: list[Fact] = Field(default_factory=list)
    duration: list[Fact] = Field(default_factory=list)
    temperature: list[Fact] = Field(default_factory=list)
    medications: list[Fact] = Field(default_factory=list)
    anamnesis: list[Fact] = Field(default_factory=list)


class EncounterCreate(BaseModel):
    transcript: str = Field(min_length=3, max_length=30000)
    speaker_roles: dict[str, SpeakerAssignment] = Field(default_factory=dict, max_length=64)

    @field_validator("transcript")
    @classmethod
    def clean_transcript(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Расшифровка пуста")
        return value


class EncounterUpdate(BaseModel):
    expected_version: int = Field(ge=1)
    draft: Draft
    speaker_roles: dict[str, SpeakerAssignment] | None = Field(default=None, max_length=64)


class EncounterConfirm(BaseModel):
    expected_version: int = Field(ge=1)


class ExtractionResult(BaseModel):
    draft: Draft
    mode: Literal["rules", "ollama"]
    model: str | None = None
    warning: str | None = None


class EncounterView(BaseModel):
    version: int
    extraction_mode: str = "legacy"
    extraction_model: str | None = None
    extraction_warning: str | None = None
    id: int
    transcript: str
    speaker_roles: dict[str, SpeakerAssignment] = Field(default_factory=dict)
    draft: Draft
    confirmed: Draft | None
    status: Literal["draft", "confirmed"]
    created_at: datetime
    confirmed_at: datetime | None


class RoleAnalysisRequest(BaseModel):
    transcript: str = Field(min_length=3, max_length=30000)


class RoleAnalysis(BaseModel):
    speakers: dict[str, SpeakerAssignment]
    warning: str | None = None
    model: str | None = None


def utc_now() -> datetime:
    return datetime.now(timezone.utc)
