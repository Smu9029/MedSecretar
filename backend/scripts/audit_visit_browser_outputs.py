"""Read-only comparison of real UI screenshots, authenticated synthetic PDF exports and official source pages."""
from pathlib import Path
from argparse import ArgumentParser
import csv, json, math, statistics, warnings
import pymupdf as fitz
import numpy as np
from PIL import Image, ImageFont, ImageDraw
ROOT=Path(__file__).resolve().parents[2]
WS=ROOT/'backend/app/workspace'
def js(p):return json.loads(p.read_text())
def pgshape(a,b):return max(abs(a.rect.width-b.rect.width),abs(a.rect.height-b.rect.height))
def exportcheck(visit,blank,filled,template):
    edit=visit.get('edit')
    if not edit:return None
    field=next(f for f in template['fields'] if f['id']==edit['id']);p=filled[field['page']];r=p.rect;b=field['box']
    box=fitz.Rect(b['x']*r.width,b['y']*r.height,(b['x']+b['width'])*r.width,(b['y']+b['height'])*r.height)
    if field['kind'] in ('checkbox','underline'):
        def pixels(pg):
            pix=pg.get_pixmap(matrix=fitz.Matrix(2,2),clip=box,colorspace=fitz.csGRAY,alpha=False)
            return np.frombuffer(pix.samples,dtype=np.uint8).astype(float)
        a=pixels(blank[field['page']]);b=pixels(p)
        return 'yes' if np.sum(np.abs(a-b)>24)>=3 else 'check'
    txt=p.get_textbox(box+(-1.5,-3,1.5,3))
    return ('yes' if str(edit['value']) in txt else 'check')
def visual(pg,shot):
    ui=Image.open(shot).convert('L');W,H=ui.size; ww=round(H*pg.rect.width/pg.rect.height)
    # A viewport may be narrower than a wide landscape document; infer the true page width from the original aspect.
    x=(W-ww)/2
    if x < -2: return -1,None
    shown=ui.crop((round(x),0,round(x+ww),H))
    size=(150,round(150*pg.rect.height/pg.rect.width));ss=shown.resize(size,Image.Resampling.LANCZOS)
    pix=pg.get_pixmap(matrix=fitz.Matrix(.7,.7),colorspace=fitz.csGRAY,alpha=False)
    ref=Image.frombytes('L',(pix.width,pix.height),pix.samples).resize(size,Image.Resampling.LANCZOS)
    aa=np.array(ss,dtype=float); bb=np.array(ref,dtype=float)
    # Crop sticky toolbar fringes only. Text inserted by the synthetic visit intentionally differs from blank.
    cut=max(2,round(size[1]*.055));a=aa[cut:-cut,3:-3];b=bb[cut:-cut,3:-3]
    if np.std(b)<2.5:return None,round(float(np.mean(np.abs(a-b))/255),4)
    corr=float(np.corrcoef(a.ravel(),b.ravel())[0,1]) if np.std(a)>.01 else 0
    return round(corr,3),round(float(np.mean(np.abs(a-b))/255),4)
def render_small(pg):
    pix=pg.get_pixmap(matrix=fitz.Matrix(.6,.6),colorspace=fitz.csGRAY,alpha=False)
    return np.array(Image.frombytes('L',(pix.width,pix.height),pix.samples).resize((130,180),Image.Resampling.LANCZOS),dtype=float)
def main(folder):
    order=js(WS/'library/catalog.json')+js(WS/'library/catalog_202612.json')
    result=[];allpages=[];suspicious=[];mixed=[]
    for meta in order:
        id=meta['id'];d=folder/id
        if not (d/'audit.json').exists():continue
        visit=js(d/'audit.json'); check=None
        vp=js(d/'viewport.json') if (d/'viewport.json').is_file() else {};whole={p['page']:p for p in vp.get('pages',[])}
        if not visit.get('ok'): continue
        tp=js(WS/'form_layout_curated'/(id+'.json'))
        with fitz.open(WS/'library/files'/(id+'.pdf')) as blank,fitz.open(d/'filled.pdf') as printed:
            assert len(blank)==len(printed)==len(visit['pages'])
            check=exportcheck(visit,blank,printed,tp);sizes=[]
            if (d/'chromium-print.pdf').exists():
                with fitz.open(d/'chromium-print.pdf') as native:
                    assert len(native)==len(blank),(id,len(native),len(blank))
                    sizes=[round(pgshape(x,y),3) for x,y in zip(native,blank)]
                    if max(sizes)>1.55:suspicious.append([id,0,'Native print size',max(sizes)])
                    native_delta=[];native_corr=[]
                    for i,(pg,reference) in enumerate(zip(native,printed),1):
                        a=render_small(pg);b=render_small(reference);mae=float(np.abs(a-b).mean()/255)
                        cc=float(np.corrcoef(a.ravel(),b.ravel())[0,1]) if np.std(b)>2 and np.std(a)>.001 else None
                        native_delta.append(mae)
                        if cc is not None:native_corr.append(cc)
                        if mae>.045 or (cc is not None and cc<.65):suspicious.append([id,i,'Native print raster',round(mae,4),round(cc,3) if cc is not None else None])
                    mixed.append({'id':id,'pages':len(blank),'mixed_sizes':any(pgshape(blank[0],pg)>1 for pg in blank),'size_error_pt':max(sizes),'max_raster_delta':round(max(native_delta),4),'min_raster_correlation':round(min(native_corr),3) if native_corr else None})
            for p,orig,out in zip(visit['pages'],blank,printed):
                if pgshape(orig,out)>.05:suspicious.append([id,p['n'],'PDF page size',pgshape(orig,out)])
                path=d/('page-%d.jpg'%p['n']);cc,mae=visual(orig,path)
                if cc is not None and (cc < .52 and (mae is None or mae>.035)):suspicious.append([id,p['n'],'visual correlation',cc,mae])
                if p['ink96']<12:suspicious.append([id,p['n'],'near-empty source',p['ink96']])
                allpages.append({'id':id,'code':meta['code'],'page':p['n'],'fully_visible':bool(whole.get(p['n'],{}).get('visibleWhole')),'width':p['bitmap'][0],'height':p['bitmap'][1],'editable':p['fields'],'protected':p['protected'],'geometry_error':p['geometryMax'],'ink':p['ink96'],'correlation':cc,'mean_delta':mae,'screenshot':str(path.relative_to(folder))})
        if check in ('check','mark'):suspicious.append([id,visit['edit']['page'],'edited text/mark',check])
        result.append({'id':id,'code':meta['code'],'name':visit['title'],'pages':len(visit['pages']),'fields':visit['editable'],'protected':visit['protected'],'edited':bool(visit.get('edit')),'edit_in_export':check,'zoom':visit['zoom'],'reopen':visit['reopen'],'download_bytes':visit['pdf'],'print_pages':len(visit['print'])})
    for fname,rows in [('by-form.csv',result),('by-page.csv',allpages)]:
        if rows:
            with (folder/fname).open('w',encoding='utf-8-sig',newline='') as out:
                wr=csv.DictWriter(out,fieldnames=list(rows[0].keys()));wr.writeheader();wr.writerows(rows)
    fnt=ImageFont.truetype(str(WS/'fonts/LiberationSerif-Regular.ttf'),14)
    directory=folder/'contact';directory.mkdir(exist_ok=True)
    for n in range(0,len(allpages),12):
        batch=allpages[n:n+12];im=Image.new('RGB',(1000,940),'#dee4e4');dr=ImageDraw.Draw(im)
        for j,p in enumerate(batch):
            img=Image.open(folder/p['screenshot']).convert('RGB');srcw=round(img.height*p['width']/p['height']);left=max(0,round((img.width-srcw)/2));img=img.crop((left,0,min(img.width,left+srcw),img.height));img.thumbnail((234,197),Image.Resampling.LANCZOS)
            x=(j%4)*250;y=(j//4)*310;im.paste(img,(x+(250-img.width)//2,y+8));dr.text((x+6,y+207),f"{p['code'][:27]} · стр. {p['page']}",fill='black',font=fnt);dr.text((x+6,y+227),p['id'][:30],fill='#485050',font=fnt);dr.text((x+6,y+246),f"Поля: {p['editable']}  ·  защ.: {p['protected']}",fill='#485050',font=fnt)
        im.save(directory/('sheet-%02d.jpg'%(n//12+1)),quality=74)
    tally=dict(forms=len(result),pages=len(allpages),full_visible=sum(r['fully_visible'] for r in allpages),editable=sum(r['fields'] for r in result),protected=sum(r['protected'] for r in result),edited=sum(r['edited'] for r in result),native_print=mixed,flags=suspicious)
    tally['source_exceptions']=[]
    for id,n,reason,*rest in suspicious:
        if reason!='near-empty source':continue
        with fitz.open(WS/'library/files'/(id+'.pdf')) as source:
            pg=source[n-1]
            if id=='consent-1051' and n==2 and 'дата оформления' in pg.get_text() and len(pg.get_text())<110:
                tally['source_exceptions'].append({'id':id,'page':n,'finding':'Малозаполненный оригинал: заголовок приложения и строка «(дата оформления)».','matched':True})
            elif id=='tomsk-flow' and n==2 and not pg.get_text().strip() and len(pg.get_drawings())==2:
                tally['source_exceptions'].append({'id':id,'page':n,'finding':'В оригинале два графических прямоугольника, текста и рисунков с данными нет.','matched':True})
    (folder/'validation.json').write_text(json.dumps(tally,ensure_ascii=False,indent=2))
    print(json.dumps({k:v if k not in ('native_print','flags') else len(v) for k,v in tally.items()}))
if __name__=='__main__':
    a=ArgumentParser();a.add_argument('folder',type=Path);args=a.parse_args();main(args.folder)
