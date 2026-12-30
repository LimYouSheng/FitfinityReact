"""Preserve PostgreSQL's exact end-of-day TIME in the application connection pool."""

from datetime import time

from psycopg.types.datetime import TimeBinaryDumper, TimeBinaryLoader, TimeDumper, TimeLoader

from app.schedule_time import DAY_END

# PostgreSQL binary TIME counts microseconds since midnight.
_BINARY_END = (86_400_000_000).to_bytes(8, "big")
_TEXT_END = b"24:00:00"


class _ClockLoader(TimeLoader):
    def load(self, data):
        return DAY_END if data == _TEXT_END else super().load(data)


class _ClockBinaryLoader(TimeBinaryLoader):
    def load(self, data):
        return DAY_END if data == _BINARY_END else super().load(data)


class _ClockDumper(TimeDumper):
    def dump(self, value):
        return _TEXT_END if value == DAY_END else super().dump(value)


class _ClockBinaryDumper(TimeBinaryDumper):
    def dump(self, value):
        return _BINARY_END if value == DAY_END else super().dump(value)


def configure_schedule_times(connection, _record):
    """Scope scalar and array conversion to this engine, including bulk schedule updates."""
    adapters = connection.adapters
    adapters.register_loader("time", _ClockLoader)
    adapters.register_loader("time", _ClockBinaryLoader)
    adapters.register_dumper(time, _ClockDumper)
    adapters.register_dumper(time, _ClockBinaryDumper)
