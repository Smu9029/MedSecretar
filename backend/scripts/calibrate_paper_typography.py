"""Measure paper baselines from public catalog originals, never from patient data.

Raster pages use offline Tesseract hOCR coordinates. Pass a cache rendered at
the same scale and prepared from the published blank PDFs. The runtime has no
OCR dependency. Unreliable measurements are omitted instead of guessed.
"""
from argparse import ArgumentParser
from collections import Counter
import json
from pathlib import Path
import re
from statistics import median
import xml.etree.ElementTree as ET

import pymupdf as fitz
import numpy as np

from app.workspace import form_filling as forms

SCALE = 2.5


def numbers(title, key):
    match = re.search(rf"(?:^|;\s*){key} ([^;]+)", title)
    return list(map(float, match[1].split())) if match else []


def digital_rows(page):
    for block in page.get_text("dict", flags=0)["blocks"]:
        for line in block.get("lines", []):
            if line["dir"] != (1., 0.) or page.rotation:
                continue
            for span in line["spans"]:
                if sum(ch.isalpha() for ch in span["text"]) < 2:
                    continue
                size = span["size"]
                if 6 <= size <= 14:
                    box = fitz.Rect(span["bbox"])
                    yield box, span["origin"][1], 0., size, "pdf"


def scan_rows(path, font):
    if not path.is_file():
        return
    root = ET.parse(path).getroot()
    for line in root.iter():
        if line.get("class") not in {"ocr_line", "ocr_header", "ocr_textfloat"}:
            continue
        title = line.get("title", "")
        b, baseline = numbers(title, "bbox"), numbers(title, "baseline")
        if len(b) != 4 or len(baseline) != 2 or abs(baseline[0]) > .12:
            continue
        for word in line.iter():
            if word.get("class") != "ocrx_word":
                continue
            wx = numbers(word.get("title", ""), "bbox")
            conf = numbers(word.get("title", ""), "x_wconf")
            value = "".join(word.itertext()).strip()
            if len(wx) != 4 or not conf or conf[0] < 72 or not re.fullmatch(r"[А-Яа-яЁёA-Za-z]{3,30}",value):
                continue
            unit_width=font.text_length(value,fontsize=1)
            if not unit_width:
                continue
            x0,y0,x1,y1=[x/SCALE for x in wx]
            size=(x1-x0)/unit_width
            actual=(b[3]+baseline[1]+baseline[0]*(wx[0]-b[0]))/SCALE
            if 6.4 <= size <= 13 and 3.2 <= (y1-y0) <= 14 and abs(actual-y1) <= 4.5:
                yield fitz.Rect(x0,y0,x1,y1),actual,baseline[0],size,"scan"


def field_metrics(rect, rows, declared, *, kind):
    if kind not in ("text","number","date") or not 5.7 <= rect.height <= 20:
        return None
    left, top, right, bottom=rect
    local=[]
    for box,base,slope,size,source in rows:
        horizontal=max(left-box.x1, box.x0-right)
        if horizontal < -.85 or horizontal > 62:
            continue
        # Nearby label must be on the actual writing line, not the next row.
        by=base+slope*(left-box.x0)
        if not bottom-5 <= by <= bottom+.6 or not top+3 <= by:
            continue
        if not max(6,declared-1.6) <= size <= min(13,declared+4.0):
            continue
        penalty=abs(bottom-by-1.)*7 + max(0,horizontal) + (4 if box.x0>=right else 0)
        local.append((penalty,by,size,source))
    if not local:
        return None
    local.sort()
    _,base,size,via=local[0]
    close=[n for n in local if abs(n[1]-base)<1.1 and n[0]<=local[0][0]+24]
    if via=="scan" and len(close)>1:
        size=median(n[2] for n in close)
        base=median(n[1] for n in close)
    # Never exceed the free writing line height; exclude guesses with less
    # than six points of usable cap height and preserve normal descenders.
    size=min(size,(base-top+.7)/.68)
    if size < 6:
        return None
    return [round(base,3),round(size,3)]


def underline_metric(rect, raster, declared, local_size, *, kind):
    """Anchor a blank to a real continuous stroke when no label is close."""
    if kind not in ("text","number","date") or not 5.7 <= rect.height <= 20 or rect.width<8:
        return None
    h,w=raster.shape
    x0=max(0,int((rect.x0+1)*SCALE));x1=min(w,int(min(rect.x0+44,rect.x1-.8)*SCALE))
    y0=max(0,int((rect.y1-2.2)*SCALE));y1=min(h,int((rect.y1+2)*SCALE)+1)
    if x1-x0<12 or y1<=y0:
        return None
    scores=np.mean(raster[y0:y1,x0:x1]<155,axis=1)
    row=int(np.argmax(scores))
    if scores[row]<.69:
        return None
    base=(y0+row)/SCALE-1.0
    size=min(local_size or declared,(base-rect.y0+.65)/.68)
    if size<6 or not rect.y0+3<=base<=rect.y1+.6:
        return None
    return [round(base,3),round(size,3)]


def native_metrics(doc,page,field,rect,widgets):
    label=re.fullmatch(r"p\d+_widget(\d+)",field["id"])
    if not label or page.rotation or field["kind"] not in ("text","number","date"):
        return None
    index=int(label[1])
    if index>=len(widgets):
        return None
    widget=widgets[index]
    if widget.field_type!=fitz.PDF_WIDGET_TYPE_TEXT or widget.field_flags & (4096 | 8192):
        return None  # multiline/password fields do not have a single baseline
    if not 6<=widget.text_fontsize<=14 or widget.text_format:
        return None
    # Ask the native widget engine to position a throwaway Latin probe in
    # memory. Never save the document or apply the probe to the source file.
    widget.field_value="Hnm012"
    widget.update()
    typ,ref=doc.xref_get_key(widget.xref,"AP/N")
    if typ!="xref":
        return None
    ap=doc.xref_stream(int(ref.split()[0]))
    origin=re.search(rb"([-\d.]+) ([-\d.]+) Td",ap)
    if not origin:
        return None
    x=widget.rect.x0+float(origin[1])
    baseline=widget.rect.y1-float(origin[2])
    if not rect.x0-.1<=x<=rect.x1-4 or not rect.y0+3<=baseline<=rect.y1+.6:
        return None
    return [round(baseline,3),round(widget.text_fontsize,3),round(x,3)]


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument("--hocr",type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--forms",nargs="*")
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    for entry in forms.form_library.catalog():
        name=entry["id"]
        if args.forms and name not in args.forms:
            continue
        t=forms.template(name)
        calibration={}
        pages=Counter()
        with fitz.open(forms.form_library.LIBRARY/"files"/(name+".pdf")) as pdf:
            for index,page in enumerate(pdf):
                rows=list(digital_rows(page))
                via="pdf"
                if not rows:
                    via="scan"
                    rows = list(scan_rows(args.hocr / f"{name}-{index}.hocr", forms.paper_typeface()))
                raster=None
                if len(rows)<28 or via=="scan" or len(pdf)<=2:
                    pix=page.get_pixmap(matrix=fitz.Matrix(SCALE,SCALE), colorspace=fitz.csGRAY, alpha=False)
                    raster=np.frombuffer(pix.samples,dtype=np.uint8).reshape((pix.height,pix.width))
                if rows:
                    pages[via]+=1
                widgets=list(page.widgets() or ())
                for field in t["fields"]:
                    if field["page"]!=index or forms.is_protected(field):
                        continue
                    rect=forms.field_rect(field,page)
                    result=native_metrics(pdf,page,field,rect,widgets)
                    if result:
                        pages["native_fields"]+=1
                    else:
                        result=field_metrics(rect,rows,field["font_size"],kind=field["kind"])
                    if result is None and raster is not None:
                        local=[r[3] for r in rows if abs(r[1]-rect.y1)<18]
                        result=underline_metric(rect,raster,field["font_size"],median(local) if local else None,kind=field["kind"])
                        if result:
                            pages["stroke_fields"]+=1
                    if result and field["kind"]=="number" and "год" in field["label"].lower():
                        face = forms.paper_typeface()
                        digits = "00" if any(tag in field["id"] for tag in ("cur_p0_322_487", "cur_p0_322_491")) else "0000"
                        result[1] = min(result[1], round((rect.width - .4) / face.text_length(digits, fontsize=1), 3))
                    original = t["paper_metrics"].get(field["id"])
                    if original and len(original) > 3:
                        # Keep a manually matched scan line intact on the same form revision.
                        result = original
                    if result and result[1]>=6:
                        calibration[field["id"]]=result
        item={"pdf_sha256":t["pdf_sha256"],"paper_fields_sha256":forms.paper_fields_hash(t["fields"]),
              "source_pages":dict(pages),"fields":calibration}
        (args.out/(name+".json")).write_text(json.dumps(item,ensure_ascii=False,separators=(",",":"))+"\n")
        print(name,len(calibration),dict(pages),flush=True)

if __name__=="__main__":
    main()
