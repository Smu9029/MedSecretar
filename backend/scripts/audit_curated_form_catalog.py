"""Report page-level coverage and fail if any catalog item lacks a reviewed preset."""
import argparse
import csv
from collections import Counter
import sys

from app.workspace.form_filling import template, is_protected, form_library


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-missing", action="store_true")
    parser.add_argument("--csv", help="Write UTF-8 CSV with one row per page")
    args = parser.parse_args()
    total = Counter()
    rows = []
    for form in form_library.catalog():
        data = template(form["id"])
        verified = data["coverage"] == "curated"
        pages = len(data["pages"])
        counts = Counter(f["page"] for f in data["fields"] if not is_protected(f))
        locked = Counter(f["page"] for f in data["fields"] if is_protected(f))
        total["forms"] += 1
        total["pages"] += pages
        if verified:
            total["curated_forms"] += 1
            total["curated_pages"] += pages
            total["editable"] += sum(counts.values())
            total["protected"] += sum(locked.values())
        else:
            print(f"Не сверено: {form['id']} ({pages} стр.)", file=sys.stderr)
        for i in range(pages):
            status = "Сверено" if verified else "Нужна ручная сверка"
            if verified and not counts[i]:
                status += " — нет заполняемых областей"
            rows.append([form["id"], form["code"], form["title"], i + 1, pages,
                         counts[i], locked[i], status, data["pdf_sha256"]])
    if args.csv:
        with open(args.csv, "w", encoding="utf-8-sig", newline="") as stream:
            tab = csv.writer(stream, delimiter=";")
            tab.writerow(["ID", "Код", "Бланк", "Страница", "Страниц в бланке",
                          "Заполняемые поля", "Защищённые области", "Ручная проверка", "SHA-256 исходника"])
            tab.writerows(rows)
    print(dict(total))
    return int(not args.allow_missing and total["curated_forms"] != total["forms"])


if __name__ == "__main__":
    sys.exit(main())
