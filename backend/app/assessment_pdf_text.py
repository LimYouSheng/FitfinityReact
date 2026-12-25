"""Printable Unicode widget appearances using the bundled SIL OFL Unifont bitmaps."""

import gzip
from functools import cache
from pathlib import Path


@cache
def _glyphs():
    # Only the fixed glyph table is shared across requests. Never cache a client's text.
    font = Path(__file__).with_name("assessment_assets") / "unifont-16.0.04.hex.gz"
    with gzip.open(font, "rt", encoding="ascii") as rows:
        return {chr(int(row[:4], 16)): row[5:].strip() for row in rows}


def _lines(text, columns):
    glyphs = _glyphs()
    line, used = [], 0
    for paragraph in text.expandtabs(4).splitlines():
        for symbol in paragraph:
            # Show the Unicode number for unassigned or supplementary characters.
            for part in symbol if symbol in glyphs else f"[U+{ord(symbol):04X}]":
                glyph = glyphs[part]
                size = len(glyph) // 32  # 16 rows of one or two bytes each
                if used + size > columns:
                    yield line
                    line, used = [], 0
                line.append(glyph)
                used += size
        yield line
        line, used = [], 0


def unicode_appearance(text, width, height):
    """Draw 8 pt image masks in /AP only. The complete /V stays editable and importable."""
    scale = min(0.5, (width - 2) / 16, (height - 2) / 16)
    columns = int((width - 2) / (8 * scale))
    actual = text.encode("utf-16-be").hex()
    commands = [f"/Tx BMC /Span << /ActualText <FEFF{actual}> >> BDC"]
    for index, line in enumerate(_lines(text, columns)):
        y = height - 1 - scale * (16 + 18 * index)
        if y < 0:
            break
        if not line:
            continue
        pixels = sum(len(glyph) for glyph in line) // 4
        # A PDF mask is row-major. Each glyph contributes one or two bytes per row.
        parts = [(glyph, len(glyph) // 16) for glyph in line]
        rows = "".join(
            glyph[row * step : (row + 1) * step] for row in range(16) for glyph, step in parts
        )
        commands.append(
            f"q 0 g {pixels * scale:g} 0 0 {16 * scale:g} 1 {y:g} cm "
            f"BI /W {pixels} /H 16 /IM true /BPC 1 /D [1 0] /F /AHx ID\n{rows}>\nEI Q"
        )
    return "\n".join([*commands, "EMC EMC"]).encode("ascii")
