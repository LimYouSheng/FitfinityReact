"""English count labels for notices and reports."""

from decimal import Decimal, InvalidOperation


def quantity(count: int | float | Decimal | str, unit: str) -> str:
    """Preserve the recorded value, including formatted counts and exercise ranges."""
    try:
        single = Decimal(str(count)) == 1
    except InvalidOperation:
        single = False
    return f"{count} {unit}{'' if single else 's'}"
