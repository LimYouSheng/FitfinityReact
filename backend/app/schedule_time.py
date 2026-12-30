"""Local, minute-precision intervals. Only an end of 00:00 means the end of the day."""

from datetime import time

# Python cannot express PostgreSQL TIME '24:00'. Reserve its last sub-minute
# value for this boundary in memory. It is never rounded or stored as 23:59.
DAY_END = time.max


def parse_end(clock: str) -> time:
    return DAY_END if clock == "00:00" else time.fromisoformat(clock)


def valid_interval(start: str, end: str) -> bool:
    """The calling contract has already checked the HH:MM syntax."""
    return start < end or (end == "00:00" and start != end)


def valid_times(start: time, end: time) -> bool:
    def minute(t):
        return type(t) is time and t.tzinfo is None and not t.second and not t.microsecond

    return (
        minute(start)
        and (minute(end) or end == DAY_END)
        and start < end
        and (start != time.min or end != DAY_END)
    )


def clock_end(end: time) -> time:
    return time.min if end == DAY_END else end


def format_end(end: time) -> str:
    return clock_end(end).strftime("%H:%M")


def minutes(value: time) -> int:
    return 1440 if value == DAY_END else value.hour * 60 + value.minute


def end_at_minute(value: int) -> time:
    return DAY_END if value == 1440 else time(*divmod(value, 60))
