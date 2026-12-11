import sys

from openpyxl import load_workbook

from app.database import SessionLocal
from app.models import Item

FIELDS = {
    "material": "材質",
    "tooth_hardening": "歯面焼入",
    "material_form": "素材",
    "remarks": "備考",
}


def clean(value):
    if value is None:
        return None
    text = str(value).strip()
    if not text or text == "-":
        return None
    return text


path = sys.argv[1]
wb = load_workbook(path, data_only=True, read_only=True)
ws = wb["鉄道ギヤ実績"]
rows = list(ws.iter_rows(values_only=True))
headers = [str(value).strip() if value is not None else "" for value in rows[0]]
index = {name: position for position, name in enumerate(headers) if name}

figures = {}
for row in rows[1:]:
    figure = clean(row[index["図番"]])
    if not figure:
        continue
    entry = figures.setdefault(figure, {})
    for field, column in FIELDS.items():
        value = clean(row[index.get(column, -1)]) if column in index else None
        if value:
            entry[field] = value

db = SessionLocal()
items = db.query(Item).all()
matched_figures = set()
updated_items = 0
updated_fields = 0
for item in items:
    names = [item.name, *str(item.display_name or "").split("|")]
    text = " ".join(name for name in names if name)
    matches = [figure for figure in figures if figure and figure in text]
    if not matches:
        continue
    figure = max(matches, key=len)
    values = figures[figure]
    matched_figures.add(figure)
    changed = False
    for field, value in values.items():
        if getattr(item, field) != value:
            setattr(item, field, value)
            updated_fields += 1
            changed = True
    if changed:
        updated_items += 1

db.commit()
print("figures", len(figures), "matched_figures", len(matched_figures))
print("updated_items", updated_items, "updated_fields", updated_fields)
print("unmatched", sorted(set(figures) - matched_figures))
db.close()
