"""Build local, hash-bound overlay presets from blank PDF writing lines.

Development tool only: requires OpenCV and tesseract with Russian language data.
Runtime uses the checked-in JSON; it never OCRs or downloads a patient's files.
Inspect rendered overlays before updating the bundled presets.
"""
import argparse
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import pymupdf as fitz

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / 'app/workspace/library'
PROTECTED = re.compile(r'подпис|печать|штамп|факсим|signature|stamp|seal|м\.\s?п\.', re.I)


def merge_intervals(intervals, distance=3):
    result = []
    for left, right in sorted(intervals):
        if result and left <= result[-1][1] + distance:
            result[-1] = (result[-1][0], max(right, result[-1][1]))
        else:
            result.append((left, right))
    return result


def overlaps(a, b):
    return min(a['x']+a['width'], b['x']+b['width']) > max(a['x'], b['x']) and min(a['y']+a['height'], b['y']+b['height']) > max(a['y'], b['y'])


def page_layout(item, number, cache, tessdata):
    path = LIBRARY / 'files' / (item['id'] + '.pdf')
    with fitz.open(path) as doc:
        page = doc[number]
        if list(page.widgets() or []):
            return []
        pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
        image = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
        gray = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
        height, width = gray.shape
        words = []
        if len(page.get_text().strip()) > 60:
            words = [(2*x0, 2*y0, 2*x1, 2*y1, text) for x0, y0, x1, y1, text, *_ in page.get_text('words') if re.search(r'[a-zA-Z0-9А-Яа-яЁё]', text) and not re.fullmatch(r'[_.,—–-]+', text)]
        else:
            stem = cache / f"{item['id']}-p{number}"
            png = stem.with_suffix('.png')
            tsv = stem.with_suffix('.tsv')
            if not tsv.exists() or not tsv.read_text().startswith("level\t"):
                pix.save(str(png))
                command = ['tesseract', str(png), 'stdout', '-l', 'rus', '--psm', '3', '-c', 'tessedit_create_tsv=1']
                if tessdata:
                    command[3:3] = ['--tessdata-dir', tessdata]
                process = subprocess.run(command, capture_output=True, check=True, env={**os.environ, 'OMP_THREAD_LIMIT': '1'})
                tsv.write_bytes(process.stdout)
            for row in csv.DictReader(io.StringIO(tsv.read_text()), delimiter='\t', quoting=csv.QUOTE_NONE):
                text = row.get('text', '').strip()
                if not text or float(row.get('conf', -1)) < 25 or not re.search(r'[a-zA-Z0-9А-Яа-яЁё]', text):
                    continue
                x, y, w, h = [int(row[key]) for key in ['left', 'top', 'width', 'height']]
                words.append((x, y, x+w, y+h, text))
        binary = cv2.threshold(gray, 190, 255, cv2.THRESH_BINARY_INV)[1]
        horizontal = cv2.morphologyEx(binary, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(25, width//45), 1)))
        vertical = cv2.morphologyEx(binary, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(22, height//70))))
        components = cv2.connectedComponentsWithStats(horizontal, 8)[2][1:]
        vlines = cv2.connectedComponentsWithStats(vertical, 8)[2][1:]
        lines = [(int(x), int(y+h/2), int(x+w)) for x,y,w,h,_ in components if w >= 28 and h <= 8 and x > width*.035 and x+w < width*.98 and y > height*.05 and y < height*.96]
        fields = []
        for x0, bottom, x1 in sorted(lines, key=lambda v: (v[1], v[0])):
            if item['id'].endswith('2025') and bottom < height*.25 and x0 > width*.48:
                continue
            # Keep the original printed words and separator strokes unobscured.
            top = bottom - 24
            previous = [y for a,y,b in lines if y < bottom-4 and y > top-4 and min(b,x1)>max(a,x0)]
            if previous:
                top = max(top, max(previous)+3)
            if bottom-top < 16:
                continue
            blockers = [(max(x0, a-4), min(x1, b+4)) for a,y,b,d,text in words if d>top+2 and y<bottom+2 and b>x0 and a<x1]
            blockers += [(max(x0,int(x)-2), min(x1,int(x+w)+2)) for x,y,w,h,_ in vlines if y<bottom and y+h>top and x>x0+3 and x<x1-3]
            intervals = merge_intervals([(x0-2, x0)] + blockers + [(x1,x1+2)])
            gaps = [(a[1]+2, b[0]-2) for a,b in zip(intervals, intervals[1:]) if b[0]-a[1] >= 34]
            for left, right in gaps:
                if right-left < 30:
                    continue
                near_left = [w for w in words if w[2] <= left+6 and w[2]>=left-260 and w[3]>=top-6 and w[1]<bottom+3]
                below = [w for w in words if w[1]>=bottom-2 and w[1]<bottom+28 and min(w[2],right)>max(w[0],left)]
                above = [w for w in words if w[3]<=top+3 and w[3]>=top-100 and min(w[2],right)>max(w[0],left)]
                label_words = near_left
                if not label_words and above:
                    last = max(w[3] for w in above)
                    label_words = [w for w in above if w[3]>=last-8]
                if not label_words and below:
                    label_words = below
                label = ' '.join(w[4] for w in sorted(label_words, key=lambda v:(round(v[1]/10),v[0]))).strip(' _.,:')[:150]
                local_text = label + ' ' + ' '.join(w[4] for w in below)
                protected = bool(PROTECTED.search(local_text))
                if not label:
                    label = f'Поле {len(fields)+1} на странице {number+1}'
                # The field is slightly above its writing line, never over its caption.
                box = dict(x=round(left/width,6), y=round((top+1)/height,6), width=round((right-left)/width,6), height=round((bottom-top-2)/height,6))
                field = dict(id=f'auto_p{number}_{round(left)}_{round(bottom)}', label=label, semantic_key='', page=number, box=box, kind='protected' if protected else 'text', font_size=max(6,min(10,round((bottom-top-2)/2/1.4,1))), max_length=1000, required=False)
                if any(overlaps(box, f['box']) for f in fields):
                    continue
                fields.append(field)
        if item['id']=='079-2025' and number==1:
            for field in fields:
                if .56 < field['box']['y'] < .75:
                    field['kind']='protected'
                    field['label']='Подпись и реквизиты врача' if field['box']['y']<.65 else 'Подпись и реквизиты руководителя'
        return fields


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--cache',type=Path,required=True)
    parser.add_argument('--tessdata')
    parser.add_argument('--forms',nargs='*')
    parser.add_argument('--workers',type=int,default=4)
    args=parser.parse_args(); args.cache.mkdir(parents=True,exist_ok=True)
    catalog=json.loads((LIBRARY/'catalog.json').read_text())
    selected=[f for f in catalog if not args.forms or f['id'] in args.forms]
    result={}
    overrides_path=ROOT/'app/workspace/form_layout_overrides.json'
    overrides=json.loads(overrides_path.read_text()) if overrides_path.exists() else {}
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for item in selected:
            with fitz.open(LIBRARY/'files'/(item['id']+'.pdf')) as doc:
                pages=len(doc)
            futures=[pool.submit(page_layout,item,p,args.cache,args.tessdata) for p in range(pages)]
            fields=[field for future in futures for field in future.result()]
            for field in fields:
                field.update(overrides.get(item['id'],{}).get(field['id'],{}))
            protected=[f for f in fields if f['kind']=='protected']
            fields=[f for f in fields if f['kind']=='protected' or not any(p['page']==f['page'] and overlaps(f['box'],p['box']) for p in protected)]
            result[item['id']]=dict(pdf_sha256=item['sha256'],fields=fields)
            print(item['id'],len(fields),'fields',flush=True)
            (args.cache/'layouts.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    (ROOT/'app/workspace/form_layouts.json').write_text(json.dumps(dict(revision=1,forms=result),ensure_ascii=False,indent=2)+'\n')

if __name__=='__main__':main()
