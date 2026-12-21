"""Install individually inspected PDF layouts without rewriting the generated baseline."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile

import pymupdf as fitz

from app.workspace.form_filling import (
    OverlayField, is_protected, native_layout, validate_fields, form_library,
)

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "app/workspace/form_layout_curated"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--check", action="store_true", help="Validate without writing any files")
    args = parser.parse_args()
    compiled = []
    for path in args.files:
        form_id = path.stem
        source = form_library.form_by_id(form_id)
        pdf = form_library.LIBRARY / "files" / (form_id + ".pdf")
        checksum = hashlib.sha256(pdf.read_bytes()).hexdigest()
        if checksum != source["sha256"]:
            raise ValueError(f"{form_id}: каталог относится к другому PDF")
        raw_fields = json.loads(path.read_text())
        if not isinstance(raw_fields, list) or not raw_fields:
            raise ValueError(f"{form_id}: список проверенных полей пуст или имеет неверный формат")
        fields = [OverlayField.model_validate(item).model_dump() for item in raw_fields]
        existing, pages = native_layout(form_id, checksum)
        native = [field for field in existing if field["id"] not in {f["id"] for f in fields}]
        validate_fields(native + fields, len(pages))
        per_page = {i: [] for i in range(len(pages))}
        for field in native + fields:
            if not is_protected(field):
                per_page[field["page"]].append(field)
        for page, editables in per_page.items():
            for n, a in enumerate(editables):
                x = a["box"]
                for b in editables[:n]:
                    y = b["box"]
                    w = min(x["x"]+x["width"], y["x"]+y["width"]) - max(x["x"], y["x"])
                    h = min(x["y"]+x["height"], y["y"]+y["height"]) - max(x["y"], y["y"])
                    if w > 0 and h > 0 and w*h / min(x["width"]*x["height"], y["width"]*y["height"]) > .15:
                        raise ValueError(f"{form_id} page {page+1}: fields overlap: {a['id']} / {b['id']}")
        with fitz.open(pdf) as doc:
            assert len(doc) == len(pages)
        compiled.append((form_id, {"pdf_sha256": checksum, "revision": 2, "fields": fields}))
        print(f"{form_id}: {len(pages)} pp, {len(fields)} curated, {len(native)} native", flush=True)
    if not args.check:
        OUT.mkdir(exist_ok=True)
        for form_id, data in compiled:
            path = OUT / (form_id + ".json")
            payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
            if path.exists():
                old = json.loads(path.read_text())
                if old["fields"] == data["fields"] and old["pdf_sha256"] == data["pdf_sha256"]:
                    continue
                data["revision"] = old["revision"] + 1
                payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=OUT, delete=False) as target:
                target.write(payload)
            Path(target.name).replace(path)
            path.chmod(0o644)


if __name__ == "__main__":
    main()
