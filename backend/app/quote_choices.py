"""Quote choices (サイズ, ビジモデ, 使用機器) stored in the spelling the quote forms use.

The Excel sheets write some choices with half-width symbols ("<800", "高付加+MC",
"LT+SCAN") while the forms use full-width ones ("＜800", "高付加＋MC", "LT＋SCAN").
Mixed spellings list one choice twice in the quote filters and charts, so imports
and existing rows are kept in the form spelling.
"""

from sqlalchemy import text
from sqlalchemy.engine import Connection

# column -> (half-width, full-width) pairs. 使用ソフト is left alone: its form
# options themselves use "+" ("GOM+Dx").
_REPLACEMENTS: dict[str, tuple[tuple[str, str], ...]] = {
    "size": (("<", "＜"), (">", "＞")),
    "business_model": (("+", "＋"),),
    "machine": (("+", "＋"),),
}


def form_choice(column: str, value: str | None) -> str | None:
    """The value in the form spelling (unchanged for other columns and empty values)."""
    if not value:
        return value
    for half, full in _REPLACEMENTS.get(column, ()):
        value = value.replace(half, full)
    return value


def normalize_quote_choices(conn: Connection) -> int:
    """Rewrite existing quotes to the form spelling; returns the rows changed (0 once done)."""
    changed = 0
    for column, pairs in _REPLACEMENTS.items():
        expr = column
        params: dict[str, str] = {}
        conditions = []
        for index, (half, full) in enumerate(pairs):
            expr = f"REPLACE({expr}, :half{index}, :full{index})"
            params[f"half{index}"] = half
            params[f"full{index}"] = full
            params[f"like{index}"] = f"%{half}%"
            conditions.append(f"{column} LIKE :like{index}")
        result = conn.execute(
            text(f"UPDATE quotes SET {column} = {expr} WHERE {' OR '.join(conditions)}"),
            params,
        )
        changed += result.rowcount or 0
    return changed
