"""Audit public source PDFs independently of the overlay catalogue. No database or private files.
Output: coordinate candidates, a separate human review queue and labelled source/overlay page pairs.
A geometric candidate is *not* proof of an omitted input. No automatically discovered slot becomes editable.
"""
import argparse,csv,json,re,collections,hashlib,math
from pathlib import Path
import cv2, numpy as np,pymupdf as fitz
from PIL import Image,ImageDraw,ImageFont
WS=Path(__file__).resolve().parents[1]/'app/workspace'; SCALE=1.6
def load(p):return json.loads(p.read_text())
def runlens(b):
 x=np.flatnonzero(np.diff(np.r_[False,b,False]));return zip(x[::2],x[1::2])
def intersection(a,b):
 return max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]))
def area(a):return max(.01,(a[2]-a[0])*(a[3]-a[1]))
def nearest(words,r):
 x,y,x2,y2=r
 before=[w for w in words if w[2]<x+5 and w[2]>x-175 and abs(w[3]-y2)<11]
 below=[w for w in words if w[1]>=y2-3 and w[1]<=y2+14 and w[0]<x2+20 and w[2]>x-20]
 above=[w for w in words if w[3]<y+3 and w[3]>y-19 and w[0]<x2+12 and w[2]>x-12]
 seq=sorted(before,key=lambda w:w[0])[-10:]+sorted(below,key=lambda w:w[0])[:9]+sorted(above,key=lambda w:w[0])[:8]
 return ' '.join(w[4] for w in seq if len(w[4].strip('_ .-'))>0)[:180]
def words_on_page(pg,ocr):
 native=pg.get_text('words');words=[]
 for v in native:
  box=fitz.Rect(v[:4])*pg.rotation_matrix
  if len(v[4].strip('_.-— ')):words.append([box.x0,box.y0,box.x1,box.y1,v[4]])
 if len(''.join(v[4] for v in words))>=15:return words,'PDF'
 if ocr and ocr.exists():
  with ocr.open(encoding='utf-8') as f:
   ts=list(csv.DictReader(f,delimiter='\t'))
  for item in ts:
   if not item['text'] or float(item['conf'])<58 or not any(ch.isalnum() for ch in item['text']):continue
   x,y,w,h=[int(item[k])/2.5 for k in ('left','top','width','height')];words.append([x,y,x+w,y+h,item['text']])
  return words,'OCR' if words else 'без читаемого текста'
 return words,'без текстового слоя'
def scan(pg,fields,ocr):
 s=SCALE;p=pg.get_pixmap(matrix=fitz.Matrix(s,s),colorspace=fitz.csGRAY,alpha=False);img=np.frombuffer(p.samples,np.uint8).reshape(p.height,p.width)
 W,H=pg.rect.width,pg.rect.height;h,w=img.shape
 raw=np.uint8(img<180)*255
 kk=lambda ww,hh:cv2.getStructuringElement(cv2.MORPH_RECT,(max(1,round(ww*s)),max(1,round(hh*s))))
 hmask=cv2.morphologyEx(cv2.morphologyEx(raw,cv2.MORPH_CLOSE,kk(1.6,.5)),cv2.MORPH_OPEN,kk(13,.5))
 vmask=cv2.morphologyEx(raw,cv2.MORPH_OPEN,kk(.5,9))
 filled=np.zeros_like(raw); protected=np.zeros_like(raw);allboxes=[]
 for f in fields:
  b=f['box'];r=(b['x']*W,b['y']*H,(b['x']+b['width'])*W,(b['y']+b['height'])*H);allboxes.append((r,f))
  r0,r1,r2,r3=[round(k*s) for k in r];cv2.rectangle(protected if f['kind']=='protected' else filled,(max(0,r0-3),max(0,r1-3)),(min(w-1,r2+3),min(h-1,r3+3)),255,-1)
 mapped=cv2.bitwise_or(filled,protected);words,word_source=words_on_page(pg,ocr)
 candidates=[];sources=collections.Counter()
 def add(typ,rr,profile,priority):
  x,y,x2,y2=[round(v,1) for v in rr];sources[typ]+=1
  if not (2<=x<x2<=W-1 and 2<=y<y2<=H-1):return
  if any(intersection(rr,t['box'])/min(area(rr),area(t['box']))>.70 and abs((y+y2)/2-(t['box'][1]+t['box'][3])/2)<5 for t in candidates):return
  text=nearest(words,rr);score=priority
  if re.search(r'фамил|отчеств|имя|адрес|диагно|дата|номер|наименован|код|телефон|результат|организац',text,re.I):score+=2
  if re.search(r'подпис|печать|М\.П',text,re.I):tag='возможная защищённая зона';score+=1
  else:tag=''
  if not words:tag+='; источник без доступного текстового слоя'
  candidates.append({'kind':typ,'box':[x,y,x2,y2],'score':score,'near':text,'note':tag.strip('; '),'coverage':round(profile,3)})
 grid=cv2.morphologyEx(cv2.bitwise_or(vmask,hmask),cv2.MORPH_CLOSE,kk(1.4,1.4))
 contours,hier=cv2.findContours(grid,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_SIMPLE)
 if hier is not None:
  for i,c in enumerate(contours):
   if hier[0,i,3]<0:continue
   x,y,ww,hh=cv2.boundingRect(c);wwp=ww/s;hhp=hh/s
   if not (4<=wwp<=.91*W and 4<=hhp<=67 and ww*hh>=30*s*s):continue
   # require coherent axis-aligned four-sided interior rather than a glyph loop
   if cv2.contourArea(c)/(ww*hh)<.76:continue
   m=max(2,round(1.7*s));inner=raw[y+m:y+hh-m,x+m:x+ww-m]
   if not inner.size:continue
   occupancy=np.count_nonzero(inner)/inner.size
   if occupancy>.018:continue
   if min(wwp,hhp)<6.4 or wwp/hhp<.46:continue
   cov=np.count_nonzero(mapped[y+1:y+hh-1,x+1:x+ww-1])/max(1,(hh-2)*(ww-2))
   if cov>=.25:continue
   kind='empty-cell' if wwp>18 or wwp/hhp>1.8 else 'small-box'
   add(kind,(x/s,y/s,(x+ww)/s,(y+hh)/s),cov,4 if kind=='empty-cell' else 5)
 # Horizontal source lines, including stretches with missing partial coverage; suppress vertical rules and printed text in the band above.
 for c in cv2.findContours(hmask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0]:
  x,y,ww,hh=cv2.boundingRect(c)
  if ww<36*s or hh>3.6*s or x/s<5 or (x+ww)/s>W-4:continue
  a=max(0,y-round(9*s));b=max(a+1,y-round(1.8*s));left=x+3;end=x+ww-3
  if end-left<26*s:continue
  hidden=mapped[a:b,left:end].mean(0)>24
  ink=(raw[a:b,left:end].sum(0)>1)
  occupied=cv2.dilate(np.uint8(ink)[None,:],kk(3,1))[0]>0
  free=~(hidden|occupied)
  for l,r in runlens(free):
   if r-l<29*s:continue
   band=raw[y:y+hh,left+l:left+r]
   if not band.size or (band>0).max(0).mean()<.955 or (band>0).mean(1).max()<.905:continue
   X=(left+l)/s;X2=(left+r)/s;Y=y/s
   if X<.035*W or X2>.976*W:continue
   add('free-line',(X,(a/s),X2,Y),0,4 if X2-X>58 else 3)
 # Independently flag static labels in interiors; ignore underlining choices (they intentionally share text).
 conflicts=[]
 for r,f in allboxes:
  if f['kind'] in ('protected','checkbox','underline'):continue
  x,y,x2,y2=r;inner=(x+1,y+1,x2-1,y2-1)
  coll=[v[4] for v in words if len(v[4])>=3 and intersection(inner,v[:4])/area(v[:4])>.83 and abs(v[1]-v[3])>=4.5]
  if coll:conflicts.append({'id':f['id'],'kind':'static-text-in-field','box':[round(v,1) for v in r],'near':' '.join(coll)[:120],'label':f['label']})
 for c in candidates:
  r=c['box'];x,y,x2,y2=[round(v*s) for v in r]
  within=0
  for xx in [x,x2]:
   probe=vmask[max(0,y2-round(8*s)):min(h,y2+round(6*s)),max(0,xx-round(8*s)):min(w,xx+round(8*s))]
   within+=int(probe.size>0 and (probe.max(0)>0).any() and np.max((probe>0).sum(0))>5*s)
  head=mapped[max(0,y-round(14*s)):y,max(0,x):min(w,x2)]
  upper=float((head>0).any(0).mean()) if head.size else 0
  density=sum(intersection(r,v[:4]) for v in words if len(v[4])>=2)/area(r)
  if c['kind']=='free-line' and density>.37:reason='Печатный текст в предполагаемом поле'
  elif c['kind']=='free-line' and upper>.70:reason='Близко к существующей области выше'
  elif c['kind']=='free-line' and within:reason='Граница таблицы или ячейки'
  elif c['kind']=='empty-cell' and density>.25:reason='Ячейка включает печатные знаки'
  elif c['kind']=='empty-cell':reason='Пустая ячейка: сверить назначение по ряду и колонке'
  elif c['kind']=='small-box':reason='Маленький квадрат: сверить знак или флажок'
  else:reason='Линия: сверить назначение по подписи и соседям'
  c['triage']=reason;c['source_text']=word_source
 return img,candidates,conflicts,sources,word_source
def main(folder,ocr_dir=None):
 folder.mkdir(exist_ok=True,parents=True);(folder/'pages').mkdir(exist_ok=True);(folder/'originals').mkdir(exist_ok=True)
 entries=load(WS/'library/catalog.json')+load(WS/'library/catalog_202612.json');records=[];queue=[];static=[];detailed=[]
 for e in entries:
  fid=e['id'];layout=load(WS/'form_layout_curated'/(fid+'.json'));forms=collections.defaultdict(list)
  for f in layout['fields']:forms[f['page']].append(f)
  with fitz.open(WS/'library/files'/(fid+'.pdf')) as doc:
   for n,pg in enumerate(doc):
    rr=pg.rect;arr,cs,conf,counts,text_source=scan(pg,forms[n],ocr_dir/f'{fid}-{n}.tsv' if ocr_dir else None);key=f'{fid}__p{n+1:02}';orig=Image.fromarray(arr,'L').convert('RGB');orig.thumbnail((760,980));orig.save(folder/'originals'/(key+'.jpg'),quality=72);annot=orig.copy();dr=ImageDraw.Draw(annot,'RGBA');sx=annot.width/rr.width;sy=annot.height/rr.height
    for f in forms[n]:
     b=f['box'];x,y,x2,y2=(b['x']*annot.width,b['y']*annot.height,(b['x']+b['width'])*annot.width,(b['y']+b['height'])*annot.height)
     clr=(40,86,187) if f['kind']=='protected' else (15,132,79);dr.rectangle((x,y,x2,y2),outline=(*clr,185),fill=(*clr,27),width=1)
    for j,z in enumerate(cs):
     z.update(id=f'{key}__C{j+1:03}',form_id=fid,page=n+1);queue.append(z);x,y,x2,y2=z['box'];dr.rectangle((x*sx,y*sy,x2*sx,y2*sy),outline=(218,76,30,235),width=2)
    for z in conf:z.update(form_id=fid,page=n+1);static.append(z)
    annot.save(folder/'pages'/(key+'.jpg'),quality=74)
    records.append({'form_id':fid,'code':e['code'],'page':n+1,'text_source':text_source,'src_width':round(rr.width,1),'src_height':round(rr.height,1),'editable':sum(f['kind']!='protected' for f in forms[n]),'locked':sum(f['kind']=='protected' for f in forms[n]),'line_candidates':sum(c['kind']=='free-line' for c in cs),'cell_candidates':sum(c['kind']!='free-line' for c in cs),'text_candidates':len(conf)})
 for name,rows in [('pages',records),('uncovered',queue),('static-collisions',static)]:
  (folder/(name+'.json')).write_text(json.dumps(rows,ensure_ascii=False,separators=(',',':')))
  if rows:
   with (folder/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as of:
    wr=csv.DictWriter(of,fieldnames=list(rows[0].keys()));wr.writeheader();wr.writerows(rows)
 print(json.dumps({'forms':len(entries),'pages':len(records),'uncovered':len(queue),'static':len(static),'kinds':dict(collections.Counter(c['kind'] for c in queue))}))
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('folder',type=Path);ap.add_argument('--ocr-dir',type=Path);args=ap.parse_args();main(args.folder,args.ocr_dir)
