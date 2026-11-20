"""Correct known Russian speech recognition errors in audio transcripts."""

import re


# Map specific observed confusions and their spelling variants. Ordinary words
# and unlisted terms are left for the user to review in the transcript editor.
CORRECTIONS = {
    "брач": "врач",
    "брачь": "врач",
    "крач": "врач",
    "крачь": "врач",
    "геморой": "геморрой",
    "гемморой": "геморрой",
    "гемморрой": "геморрой",
    "гимморой": "геморрой",
    "антибилатики": "антибиотики",
    "пироцитомол": "парацетамол",
}
_CONFUSIONS = re.compile(r"\b(?:" + "|".join(map(re.escape, CORRECTIONS)) + r")\b", re.IGNORECASE)


def _replacement(original: str) -> str:
    replacement = CORRECTIONS[original.lower()]
    if original.isupper():
        return replacement.upper()
    if original[0].isupper():
        return replacement.capitalize()
    return replacement


def spelling_corrections(text: str) -> list[dict]:
    return [{"start": match.start(), "end": match.end(), "old": match[0],
             "new": _replacement(match[0])} for match in _CONFUSIONS.finditer(text)]


def correct_medical_spelling(transcript: str) -> str:
    return _CONFUSIONS.sub(lambda match: _replacement(match[0]), transcript)


def original_quote_range(raw: str, normalized: str, start: int, end: int) -> tuple[int, int] | None:
    """Map a normalized quote to its original characters, including length changes."""
    left = len(raw) - len(raw.lstrip())
    original = raw.strip()
    if correct_medical_spelling(original) != normalized or not 0 <= start < end <= len(normalized):
        return None

    def boundary(position: int, is_end: bool) -> int:
        delta = 0
        for edit in spelling_corrections(original):
            a = edit["start"] + delta
            b = a + len(edit["new"])
            if position <= a:
                return position - delta
            if position < b:
                return edit["end"] if is_end else edit["start"]
            delta += len(edit["new"]) - len(edit["old"])
        return position - delta

    return left + boundary(start, False), left + boundary(end, True)
