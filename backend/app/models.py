from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class Fact(BaseModel):
    value: str = Field(min_length=1, max_length=500)
    source: str = Field(min_length=1, max_length=1000)
    speaker: Literal["doctor", "patient", "unknown"] = "unknown"
    edited: bool = False


class Draft(BaseModel):
    complaints: list[Fact] = Field(default_factory=list)
    duration: list[Fact] = Field(default_factory=list)
    temperature: list[Fact] = Field(default_factory=list)
    medications: list[Fact] = Field(default_factory=list)
    anamnesis: list[Fact] = Field(default_factory=list)


class EncounterCreate(BaseModel):
    transcript: str = Field(min_length=3, max_length=30000)

    @field_validator("transcript")
    @classmethod
    def clean_transcript(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Расшифровка пуста")
        return value


class EncounterUpdate(BaseModel):
    draft: Draft


class EncounterView(BaseModel):
    id: int
    transcript: str
    draft: Draft
    confirmed: Draft | None
    status: Literal["draft", "confirmed"]
    created_at: datetime
    confirmed_at: datetime | None


def utc_now() -> datetime:
    return datetime.now(timezone.utc)
