"""Fixed OneFitfinity hours. All booking dates and wall times are already Singapore local."""

import json
import re
from datetime import time
from pathlib import Path

from app.auth.errors import AuthError
from app.schedule_time import DAY_END

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
CLOCK = re.compile(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]")


def read_week(weekly):
    """An unset week imposes no restrictions. An explicitly null day is closed."""
    if weekly is None:
        return None
    if not isinstance(weekly, dict) or set(weekly) != set(DAYS):
        raise ValueError("Provide opening hours for all seven days")
    for day, hours in weekly.items():
        if hours is None:
            continue
        if (
            not isinstance(hours, list)
            or len(hours) != 2
            or not all(isinstance(value, str) for value in hours)
            or not CLOCK.fullmatch(hours[0])
            or not (hours[1] == "24:00" or CLOCK.fullmatch(hours[1]))
            or hours[0] >= hours[1]
        ):
            raise ValueError(f"Invalid opening hours for {day}")
    return tuple(weekly[day] for day in DAYS)


WEEK = read_week(json.loads(Path(__file__).with_name("opening-hours.json").read_text())["weekly"])


def closing_time(value: str) -> time:
    return DAY_END if value == "24:00" else time.fromisoformat(value)


def outside_hours(weekday: int, start: time, end: time) -> str | None:
    if WEEK is None:
        return None
    hours = WEEK[weekday]
    if hours is None:
        return f"OneFitfinity is closed on {DAYS[weekday]}."
    if not (hours[0] <= start.strftime("%H:%M") and end <= closing_time(hours[1])):
        closing = "midnight" if hours[1] == "24:00" else hours[1]
        return f"Choose a time within {DAYS[weekday]} opening hours ({hours[0]}–{closing} SGT)."
    return None


def require_open(weekday: int, start: time, end: time) -> None:
    if message := outside_hours(weekday, start, end):
        raise AuthError("outside_opening_hours", message, 422)


def intersect(weekday: int, start: time, end: time) -> tuple[time, time] | None:
    """Clip existing Trainer hours for new matches without changing the stored profile."""
    if WEEK is not None:
        hours = WEEK[weekday]
        if hours is None:
            return None
        start = max(start, time.fromisoformat(hours[0]))
        end = min(end, closing_time(hours[1]))
    return (start, end) if start < end else None
