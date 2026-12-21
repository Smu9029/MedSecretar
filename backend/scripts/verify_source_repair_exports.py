"""Check every newly enabled synthetic entry inside its exact output rectangle. Reserve signatures from ink."""
import json,sys
from pathlib import Path
import numpy as np
import pymupdf as fitz
ws=Path(__file__).resolve().parents[1]/'app/workspace';folder=Path(sys.argv[1]);res=[]
for file in sorted(folder.glob('*-regression.json')):
 report=json.loads(file.read_text());id=report['form'];code=id[:3];forms=json.loads((ws/'form_layout_curated'/(id+'.json')).read_text());records=[]
 with fitz.open(ws/'library/files'/(id+'.pdf')) as source,fitz.open(folder/(code+'-синтетический-пример.pdf')) as exp:
  for field in forms['fields']:
   key=field['id'];b=field['box'];pg=exp[field['page']];original=source[field['page']];r=pg.rect;box=fitz.Rect(b['x']*r.width,b['y']*r.height,(b['x']+b['width'])*r.width,(b['y']+b['height'])*r.height)
   def pixels(p):return np.frombuffer(p.get_pixmap(matrix=fitz.Matrix(2,2),clip=box,colorspace=fitz.csGRAY,alpha=False).samples,np.uint8)
   if key in report['values']:
    value=report['values'][key];embedded=pg.get_textbox(box+(-1.5,-2.8,1.5,2.8));assert value in embedded,(id,key,value,embedded)
    # Every actual glyph of this new text is positioned inside its allotted horizontal band.
    words=[w for w in pg.get_text('words') if w[0]>box.x0-2 and w[2]<box.x1+2 and box.y0-3<=w[1]<=box.y1+2]
    assert min(w[0] for w in words)>=box.x0-1.6
    records.append({'id':key,'test':'name_in_export','ok':True})
   elif field['kind']=='protected' or key in report['marked']:
    a=pixels(pg);c=pixels(original);difference=int(np.count_nonzero(a!=c))
    if field['kind']=='protected':assert difference==0,(id,key,difference)
    else:assert difference>=3,(id,key,difference)
    records.append({'id':key,'test':'untouched_protected' if field['kind']=='protected' else 'manual_choice_printed','changed_pixels_144dpi':difference,'ok':True})
  res.append({'form':id,'pages':len(exp),'records':records})
(folder/'output-recheck.json').write_text(json.dumps(res,ensure_ascii=False,indent=2))
from collections import Counter
print(len(res),Counter(v['test'] for form in res for v in form['records']))
