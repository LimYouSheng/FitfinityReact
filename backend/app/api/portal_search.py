"""Match text at the query boundary before scope-preserving pagination."""

import re

from sqlalchemy import func

FILTER_PATTERN = r"^[^\x00-\x1f\x7f-\x9f]*$"
# Pasted tabs are word separators in free text, never in exact filter values.
SEARCH_PATTERN = r"^[^\x00-\x08\x0a-\x1f\x7f-\x9f]*$"


def contains_search_text(column, query: str):
    """Compare the displayed text before counting or paging, keeping stored values intact."""
    term = re.sub(r"[ \t]+", " ", query.strip()).lower()
    words = column.regexp_replace("[ \t]+", " ", flags="g")
    return func.lower(words).contains(term, autoescape=True)
