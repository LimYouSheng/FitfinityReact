"""Shared text checks for user-entered fields, mirrored by src/utils/validation.js."""

from unicodedata import category

SEARCH_PATTERN = r"^[^\x00-\x1f\x7f-\x9f]*$"


def valid_text(
    value: object, max_length: int, *, required: bool = False, multiline: bool = False
) -> bool:
    """Check the original input without truncating or rewriting it."""
    if not isinstance(value, str) or len(value) > max_length:
        return False
    visible = False
    for char in value:
        if multiline and char in "\t\r\n":
            continue
        kind = category(char)
        if kind in {"Cc", "Cs"}:
            return False
        if kind != "Cf" and not char.isspace():
            visible = True
    return visible or not required
