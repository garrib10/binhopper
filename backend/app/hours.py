"""Shop opening hours (Store profiles rule 1).

Shops come from OpenStreetMap with an `opening_hours` string, stored as {"text": "..."}.
This reads the common weekly form ("Mo-Sa 10:00-20:00; Su off", "Mo,Tu 11:00-19:00",
"Mo-Th 11:00-18:00, Fr-Sa 11:00-19:00") into one list of open ranges per weekday.
Anything else (holidays, "by appointment", sunrise...) returns None, and the page shows
the text as it is rather than guessing.
"""

import re

DAYS = ["mo", "tu", "we", "th", "fr", "sa", "su"]
TIME = r"(?:[01]\d|2[0-4]):[0-5]\d"
RANGES = re.compile(rf"^{TIME}-{TIME}(?:,{TIME}-{TIME})*$")
DAY = r"(?:Mo|Tu|We|Th|Fr|Sa|Su)"
DAY_SPEC = re.compile(rf"^{DAY}(?:-{DAY})?(?:,{DAY}(?:-{DAY})?)*$")


def _days(spec: str) -> list[int]:
    out: list[int] = []
    for part in spec.split(","):
        if "-" in part:
            a, b = (DAYS.index(d.lower()) for d in part.split("-"))
            out.extend(range(a, b + 1) if a <= b else [*range(a, 7), *range(0, b + 1)])
        else:
            out.append(DAYS.index(part.lower()))
    return out


def weekly_hours(text: str | None) -> list[list[list[str]]] | None:
    """Seven lists (Monday first) of [open, close] pairs; [] means closed. None if unreadable."""
    if not text or not text.strip():
        return None
    # Rules are split by ";", and sometimes by "," between day groups ("…18:00, Fr-Sa …").
    rules = [r.strip() for r in re.split(r";|,\s+(?=(?:Mo|Tu|We|Th|Fr|Sa|Su))", text.strip()) if r.strip()]
    week: list[list[list[str]] | None] = [None] * 7
    for rule in rules:
        parts = rule.split()
        if len(parts) != 2 or not DAY_SPEC.match(parts[0]):
            return None
        days, when = parts
        if when.lower() in {"off", "closed"}:
            ranges: list[list[str]] = []
        elif RANGES.match(when):
            ranges = [r.split("-") for r in when.split(",")]
        else:
            return None
        for day in _days(days):
            week[day] = ranges
    # Days a rule doesn't name are closed, as OSM reads them.
    return [d if d is not None else [] for d in week]
