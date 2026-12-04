"""Printed originals are immutable and unreviewed private values do not print."""
import hashlib
from io import BytesIO
from uuid import UUID
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import pymupdf
import pytest
from fastapi.testclient import TestClient

from app.workspace import form_filling as forms
from app.workspace.exports import render_docx, render_pdf
from app.workspace.main import app
from app.workspace.paper_font import PAPER_FONT, PAPER_FONT_NAME


def test_browser_and_document_exports_share_the_bundled_font():
    response = TestClient(app).get("/api/fonts/paper-serif-2.1.5.ttf")
    assert response.status_code == 200
    assert response.headers["content-type"] == "font/ttf"
    assert response.content == PAPER_FONT.read_bytes()
    assert all(forms.paper_typeface().has_glyph(ord(letter)) for letter in "ЁёЙщ«№»")

    snapshot = {
        "type": "protocol", "date": "2026-12-04", "version_label": "v1",
        "patient": {"name": "Ёлкина Алёна Павловна"}, "profile": {}, "fields": {},
    }
    with pymupdf.open(stream=render_pdf(snapshot), filetype="pdf") as pdf:
        assert snapshot["patient"]["name"] in pdf[0].get_text()
        embedded = [pdf.extract_font(f[0]) for f in pdf[0].get_fonts() if "LiberationSerif" in f[3]]
        assert len(embedded) == 1 and embedded[0][3]

    with ZipFile(BytesIO(render_docx(snapshot))) as docx:
        ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        font_tag = ET.fromstring(docx.read("word/fontTable.xml")).find(
            f"w:font[@w:name='{PAPER_FONT_NAME}']/w:embedRegular", ns,
        )
        assert font_tag is not None
        key = UUID(font_tag.attrib[f"{{{ns['w']}}}fontKey"])
        stored = docx.read(f"word/fonts/{key}.odttf")
        decoded = bytes(a ^ b for a, b in zip(stored[:32], key.bytes[::-1] * 2)) + stored[32:]
        assert decoded == response.content


@pytest.mark.parametrize("form_id,field_id", [
    ("072-2025","auto_p0_548_654"),
    ("legacy-027","auto_p0_193_469"),
])
def test_print_preserves_lines_and_signature_area_and_inserts_black_text(form_id,field_id):
    template=forms.template(form_id)
    path=forms.form_library.LIBRARY/"files"/(form_id+".pdf")
    source_hash=hashlib.sha256(path.read_bytes()).hexdigest()
    value="Орлова Алиса Павловна"
    blank=forms.render({"template":template,"values":{},"reviewed":True})
    filled=forms.render({"template":template,"values":{field_id:value},"reviewed":True})
    with pymupdf.open(stream=blank,filetype="pdf") as before, pymupdf.open(stream=filled,filetype="pdf") as after:
        field=next(f for f in template["fields"] if f["id"]==field_id)
        page=after[field["page"]]
        spans=[s for b in page.get_text("dict",flags=0)["blocks"] for l in b["lines"] for s in l["spans"]]
        assert [s["text"] for s in spans]==[value]
        face = spans[0]["font"].split("+")[-1].replace(" ", "").removesuffix("Regular")
        assert spans[0]["color"] == 0 and face == "LiberationSerif"
        assert any(after.extract_font(item[0])[3] for item in page.get_fonts() if "LiberationSerif" in item[3].replace(" ", ""))
        assert not page.get_drawings()  # No added underline beneath text or synthetic signature.
        strip=pymupdf.Rect(0,page.rect.height*.79,page.rect.width,page.rect.height)
        assert before[field["page"]].get_pixmap(clip=strip).samples == page.get_pixmap(clip=strip).samples
    assert hashlib.sha256(path.read_bytes()).hexdigest()==source_hash


def test_catalog_baseline_profiles_are_bound_to_actual_fields_and_are_inside_writing_lines():
    added=0
    for item in forms.form_library.catalog():
        data=forms.template(item["id"])
        fields={f["id"]:f for f in data["fields"]}
        for key,metric in data["paper_metrics"].items():
            baseline,size=metric[:2]
            f=fields[key]
            h=data["pages"][f["page"]]["height"]
            assert not forms.is_protected(f)
            assert f["box"]["y"]*h+3 <= baseline <= (f["box"]["y"]+f["box"]["height"])*h+.7,(item["id"],key,baseline)
            assert 6<=size<=14
            added+=1
    assert added>1000


@pytest.mark.parametrize("form_id,field_id", [
    ("072-2025","auto_p0_548_654"), ("legacy-027","auto_p0_193_469"),
])
def test_export_centimeter_independent_point_coordinates(form_id,field_id):
    t=forms.template(form_id)
    field=next(f for f in t["fields"] if f["id"]==field_id)
    baseline,size=t["paper_metrics"][field_id][:2]
    assert baseline and size
    text="Орлова Алиса Павловна"
    blob=forms.render({"template":t,"values":{field_id:text},"reviewed":True})
    with pymupdf.open(stream=blob,filetype="pdf") as out:
        page=out[field["page"]]
        span=next(s for b in page.get_text("dict",flags=0)["blocks"] for l in b["lines"] for s in l["spans"] if s["text"]==text)
        assert abs(span["origin"][1]-baseline)<.02
        assert abs(span["origin"][0]-forms.field_rect(field,page).x0)<.02
        assert abs(span["size"]-size)<.02


def test_native_widget_uses_original_point_size_and_appearance_position():
    t=forms.template("yaroslavl-ent")
    identity="p0_widget2"
    assert t["paper_metrics"][identity]==[168.935,11.0,110.37]
    value="Орлова Алиса Павловна"
    blob=forms.render({"template":t,"values":{identity:value},"reviewed":True})
    with pymupdf.open(stream=blob,filetype="pdf") as out:
        span=next(s for b in out[0].get_text("dict",flags=0)["blocks"]
                  for l in b["lines"] for s in l["spans"] if s["text"]==value)
        assert abs(span["origin"][0]-110.37)<.02
        assert abs(span["origin"][1]-168.935)<.02
        assert span["size"]==11


@pytest.mark.parametrize("form_id,field_id,text", [
    ("072-2025", "auto_p0_548_654", "Константинопольская Александра Всеволодовна-Ярославцева де Ла Фер"),
    ("076-2025", "cur_p1_675_191", "Аллергия на пыльцу"),
])
def test_long_text_shrinks_without_moving_its_baseline(form_id, field_id, text):
    template = forms.template(form_id)
    field = next(field for field in template["fields"] if field["id"] == field_id)
    baseline, preferred, _, stroke, min_scale = template["paper_metrics"][field_id]
    reordered = {**template, "fields": list(reversed(template["fields"]))}
    reordered["template_sha256"] = forms.schema_hash(reordered["fields"])
    assert forms.paper_calibration(reordered) == template["paper_metrics"]
    assert 0 < min_scale < 1
    data = forms.render({"template": template, "values": {field_id: text}, "reviewed": True})
    source = forms.form_library.LIBRARY / "files" / (form_id + ".pdf")
    with pymupdf.open(source) as original, pymupdf.open(stream=data, filetype="pdf") as pdf:
        page = pdf[field["page"]]
        source_image, = original[field["page"]].get_images()
        exported_image, = page.get_images()
        assert original.xref_stream_raw(source_image[0]) == pdf.xref_stream_raw(exported_image[0])
        span = next(span for block in page.get_text("dict", flags=0)["blocks"]
                    for line in block["lines"] for span in line["spans"] if span["text"] == text)
        box = forms.field_rect(field, page)
        available = box.width - stroke * preferred / 2
        ratio = (available - .2) / forms.paper_typeface().text_length(text, fontsize=preferred)
        width_scale = max(min_scale, ratio)
        font_size = preferred * ratio / width_scale
        assert span["size"] == pytest.approx(font_size * width_scale ** .5, abs=.02)
        assert span["origin"][1] == pytest.approx(baseline, abs=.02)
        assert span["bbox"][2] <= forms.field_rect(field, page).x1 + .02
        outline, = (run for run in page.get_texttrace() if run["type"] == 1)
        assert outline["linewidth"] == pytest.approx(font_size * stroke, abs=.005)
