"""Purchased-date generation and onboarding matching, independent of HTTP and storage.

Proposed sessions fit inside the shared client and trainer availability. The purchase
transaction rechecks the trainer and existing bookings before reserving any time.
"""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, time, timedelta
from itertools import combinations


class CadenceUnavailable(ValueError):
    """The selected weekdays cannot fit all purchased sessions within validity."""


@dataclass(frozen=True, order=True)
class WeeklySlot:
    weekday: int
    starts_at: time
    ends_at: time

    def __post_init__(self):
        if (
            type(self.weekday) is not int
            or not 0 <= self.weekday <= 6
            or any(
                type(t) is not time or t.tzinfo is not None or t.second or t.microsecond
                for t in (self.starts_at, self.ends_at)
            )
            or self.starts_at >= self.ends_at
        ):
            raise ValueError("Choose a valid weekday and minute-precision time interval")


@dataclass(frozen=True)
class DatedSlot:
    training_date: date
    slot: WeeklySlot


def generated_dates(start, total, validity_days, schedule):
    """Generate the exact purchased count within inclusive validity, or reject it.

    Iterate weeks, not every validity day; an unusually long historical validity cannot
    turn a bounded 365-session package into unbounded work.
    """
    if (
        type(start) is not date
        or type(total) is not int
        or not 1 <= total <= 365
        or type(validity_days) is not int
        or validity_days < 1
        or not 1 <= len(schedule) <= 7
        or any(not isinstance(slot, WeeklySlot) for slot in schedule)
        or len({slot.weekday for slot in schedule}) != len(schedule)
    ):
        raise ValueError("Review the purchased session count and weekly schedule")
    try:
        # The requested date is the inclusive availability floor. Only the first
        # scheduled visit consumes day one, even if a later visit gets moved.
        first = sorted(((slot.weekday - start.weekday()) % 7, slot) for slot in schedule)
        end = start + timedelta(days=first[0][0] + validity_days - 1)
        result = []
        for week in range((total + len(schedule) - 1) // len(schedule)):
            for offset, slot in first:
                day = start + timedelta(days=week * 7 + offset)
                if day > end:
                    raise CadenceUnavailable("The package cadence does not fit its validity")
                result.append(DatedSlot(day, slot))
                if len(result) == total:
                    return result
    except OverflowError:
        raise ValueError("The package exceeds the supported calendar") from None
    raise CadenceUnavailable("The package cadence does not fit its validity")


def covered(slot, availability):
    return any(
        hours.weekday == slot.weekday
        and hours.starts_at <= slot.starts_at
        and hours.ends_at >= slot.ends_at
        for hours in availability
    )


def overlaps(booking, occupied):
    return any(
        other.training_date == booking.training_date
        and other.slot.starts_at < booking.slot.ends_at
        and booking.slot.starts_at < other.slot.ends_at
        for other in occupied
    )


DEFAULT_SESSION_MINUTES = 60


def minutes(value):
    return value.hour * 60 + value.minute


def shared_windows(preferences, availability, duration):
    """Intersect each preference with one declared trainer interval."""
    for preference in preferences:
        for hours in availability:
            if hours.weekday != preference.weekday:
                continue
            start = max(preference.starts_at, hours.starts_at)
            end = min(preference.ends_at, hours.ends_at)
            if minutes(end) - minutes(start) >= duration:
                yield WeeklySlot(preference.weekday, start, end)


def free_windows(windows, busy, duration):
    """Return gaps shared by every purchased occurrence of a particular weekday."""
    gaps = set()
    for window in windows:
        start, limit = minutes(window.starts_at), minutes(window.ends_at)
        for occupied in busy:
            if minutes(occupied.starts_at) >= limit:
                break
            stop = minutes(occupied.starts_at)
            if stop - start >= duration:
                gaps.add((start, stop, window.weekday))
            start = max(start, minutes(occupied.ends_at))
            if start + duration > limit:
                break
        if start + duration <= limit:
            gaps.add((start, limit, window.weekday))
    # Drop contained duplicates without bridging distinct preferences or work shifts.
    latest = -1
    for start, end, day in sorted(gaps, key=lambda pair: (pair[0], -pair[1])):
        if end > latest:
            yield WeeklySlot(day, time(*divmod(start, 60)), time(*divmod(end, 60)))
            latest = end


def matching_windows(
    start,
    total,
    validity_days,
    frequency,
    preferences,
    availability,
    occupied,
    duration=DEFAULT_SESSION_MINUTES,
):
    """Group free windows by compatible weekday combination, without multiplying times."""
    if type(frequency) is not int or not 1 <= frequency <= 7:
        raise ValueError("Choose between one and seven sessions per week")
    if type(duration) is not int or not 1 <= duration < 1440:
        raise ValueError("Choose a positive session length that fits within a day")
    by_date = defaultdict(list)
    for booking in occupied:
        by_date[booking.training_date].append(booking.slot)
    options = defaultdict(list)
    for window in dict.fromkeys(shared_windows(preferences, sorted(availability), duration)):
        options[window.weekday].append(window)
    for selected_days in combinations(sorted(options), frequency):
        initial = [options[day][0] for day in selected_days]
        try:
            dated = generated_dates(start, total, validity_days, initial)
        except CadenceUnavailable:
            continue
        busy = defaultdict(list)
        for booking in dated:
            busy[booking.slot.weekday].extend(by_date[booking.training_date])
        windows = []
        for day in selected_days:
            available = list(free_windows(options[day], sorted(busy[day]), duration))
            if not available:
                break
            windows.extend(available)
        else:
            yield windows


def default_schedule(windows, duration):
    chosen = {}
    for window in windows:
        if window.weekday not in chosen:
            end = time(*divmod(minutes(window.starts_at) + duration, 60))
            chosen[window.weekday] = WeeklySlot(window.weekday, window.starts_at, end)
    return list(chosen.values())


def matching_schedule(
    start,
    total,
    validity_days,
    frequency,
    preferences,
    availability,
    occupied,
    duration=DEFAULT_SESSION_MINUTES,
):
    """Keep the original single-schedule preview for callers that do not need alternatives."""
    choices = matching_windows(
        start, total, validity_days, frequency, preferences, availability, occupied, duration
    )
    return default_schedule(next(choices, []), duration)
