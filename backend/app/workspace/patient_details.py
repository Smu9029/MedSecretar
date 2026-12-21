"""Optional verified administrative fields for document autofill, not inferred from notes."""
import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Address(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    region: str = Field("", max_length=100)
    district: str = Field("", max_length=100)
    city: str = Field("", max_length=100)
    street: str = Field("", max_length=100)
    house: str = Field("", max_length=30)
    building: str = Field("", max_length=30)
    apartment: str = Field("", max_length=30)
    phone: str = Field("", max_length=30)


class PatientDetails(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    sex: Literal["", "male", "female"] = ""
    residence: Address = Field(default_factory=Address)
    stay: Address = Field(default_factory=Address)
    oms: str = Field("", max_length=40)
    insurer: str = Field("", max_length=160)
    snils: str = Field("", max_length=20)

    @field_validator("oms", "snils")
    @classmethod
    def identifiers(cls, value, info):
        if not value:
            return value
        limit = (11,) if info.field_name == "snils" else (16,)
        digits = value.replace("-", "").replace(" ", "")
        if not digits.isascii() or not digits.isdecimal() or len(digits) not in limit:
            raise ValueError("СНИЛС: 11 цифр; полис ОМС: 16 цифр")
        return digits if info.field_name == "oms" else f"{digits[:3]}-{digits[3:6]}-{digits[6:9]} {digits[9:]}"


def save_details(c, patient_id, details):
    if details is not None:
        c.execute(
            "INSERT INTO patient_document_details(patient_id, payload) VALUES(?,?) "
            "ON CONFLICT(patient_id) DO UPDATE SET payload=excluded.payload",
            (patient_id, details.model_dump_json()),
        )


def attach_details(patient):
    patient["document_details"] = json.loads(patient.pop("details_json", None) or "{}")
    return patient
