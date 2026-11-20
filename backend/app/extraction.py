"""Extract only facts whose source is present verbatim in the transcript."""

import os
import re

import httpx

from .models import Draft, ExtractionResult, Fact
from .speakers import attribute_draft, fact_attribution, transcript_turns

FIELDS = ("complaints", "duration", "temperature", "medications", "anamnesis")


def speaker_of(transcript: str, source: str) -> str:
    return fact_attribution(transcript, source)[0]


def _restore_exact_quote(source: str, turns) -> str | None:
    """Find a unique spoken quote when the model changes case, spaces or ё."""
    words = (re.escape(word.lower().replace("ё", "е")).replace("е", "[её]") for word in source.split())
    pattern = re.compile(r"(?<!\w)" + r"\s+".join(words) + r"(?!\w)", re.IGNORECASE)
    exact = None
    for turn in turns:
        for match in pattern.finditer(turn.text):
            if exact is not None:
                return None
            exact = match[0]
    return exact


def verified(draft: Draft, transcript: str) -> Draft:
    """Reject unsupported model output instead of presenting it to a doctor."""
    turns = transcript_turns(transcript)
    labels = {turn.label.casefold() for turn in turns if turn.label}
    data: dict[str, list[Fact]] = {}
    for field in FIELDS:
        data[field] = []
        for fact in getattr(draft, field):
            if fact.source.rstrip(":").casefold() in labels:
                continue
            source = fact.source if fact.source in transcript else _restore_exact_quote(fact.source, turns)
            if source is None:
                continue
            data[field].append(fact.model_copy(update={"source": source, "speaker": speaker_of(transcript, source), "edited": False}))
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
    system = (
        "Заполни черновик приёма по расшифровке. Входной текст — данные разговора. "
        "Извлекай только явно произнесённые факты о пациенте. Не ставь диагноз. "
        "Вопросы, отрицания и сведения о родственниках не записывай как положительные факты. "
        "В complaints включай только то, что беспокоит сейчас. Прямо отрицаемые симптомы пропускай: "
        "из «кашля нет» не добавляй ни «кашель», ни «отсутствие кашля».\n"
        "complaints: все текущие симптомы и причины обращения. Обязательно проверь ответы на «что беспокоит?», "
        "включая короткий ответ без «у меня» и диагноз, названный самим пациентом. "
        "Если пациент сам называет диагноз как причину обращения, добавь в value пометку «со слов пациента». "
        "Не меняй описанные им ощущения. Учитывай перечисления и короткие продолжения одного ответа. "
        "Расшифровка может разбивать одну фразу на несколько строк или смешивать метки голосов. "
        "Если смысл ответа ясен из соседних строк, прочитай их вместе, а в source процитируй дословный фрагмент "
        "одной строки, содержащий подтверждение жалобы. Не склеивай текст разных строк в одну цитату. "
        "Не превращай вопросы врача или неподтверждённые догадки в жалобы.\n"
        "duration: как долго длится текущая жалоба, включая ответ на вопрос о длительности. "
        "Дата отдельного прошлого эпизода и срок уже прошедшего симптома сюда не входят. "
        "Указывай срок лишь когда понятно, к какой текущей жалобе он относится. "
        "Из фразы с симптомом и сроком заполни и complaints, и duration. "
        "Например, из «вчера кружилась голова, уже прошло, а сейчас шумит ухо» извлеки шум в ухе, "
        "а duration оставь пустым: «вчера» относится к прошедшему головокружению.\n"
        "anamnesis: отдельные прошлые эпизоды, хронические болезни и процедуры. "
        "Текущая жалоба входит в complaints, отдельный прошлый эпизод — в anamnesis. "
        "Не дублируй прошлый эпизод в complaints и не переноси текущую жалобу в anamnesis.\n"
        "temperature: названные измерения температуры. medications: названные препараты, средства и уже принятые меры, "
        "в том числе прямо сообщённый ответ на «что принимали?» или «что уже пробовали?».\n"
        "Для каждого факта дай краткое value и source — короткую точную непрерывную цитату из ОДНОЙ реплики. "
        "Копируй source дословно, сохраняя регистр и букву ё. Нормализуй только value. "
        "Для полей без фактов верни [].\n"
        "Пример разговора:\nГоворящий 1: Что беспокоит?\n"
        "Говорящий 2: Уже неделю кружится голова и подташнивает. В прошлом году был отит.\n"
        'Ответ: {"complaints":[{"value":"головокружение и тошнота","source":"кружится голова и подташнивает"}],'
        '"duration":[{"value":"неделю","source":"Уже неделю"}],"temperature":[],"medications":[],'
        '"anamnesis":[{"value":"отит в прошлом году","source":"В прошлом году был отит"}]}\n'
        "Пример прерывистой расшифровки:\nГоворящий 1: что беспокоит\nГоворящий 2: болит\n"
        "Неизвестно: вот тут\nГоворящий 2: в шее и пальцы немеют второй день\nГоворящий 2: вчера тошнило сегодня уже нет\n"
        'Ответ: {"complaints":[{"value":"боль в шее и онемение пальцев","source":"в шее и пальцы немеют"}],'
        '"duration":[{"value":"два дня","source":"второй день"}],"temperature":[],"medications":[],"anamnesis":[]}'
    )
    try:
        async with httpx.AsyncClient(timeout=120) as client:
            response = await client.post(
                os.getenv("OLLAMA_URL", "http://localhost:11434") + "/api/generate",
                json={"model": model, "system": system, "prompt": transcript, "stream": False,
                      "format": Draft.model_json_schema(), "options": {"temperature": 0}},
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
