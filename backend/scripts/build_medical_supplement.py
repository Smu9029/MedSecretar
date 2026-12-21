"""Rebuild the offline additions from an explicitly supplied directory of public originals.
No network, no clinical decisions, signatures or patient records. Locations in the
proof manifest refer to the displayed original at 780px wide, then normalise to PDF.
Example: .venv/bin/python backend/scripts/build_medical_supplement.py /path/to/originals
"""
from pathlib import Path
from io import BytesIO
import argparse, hashlib, json, re, tarfile
import pymupdf as pdf
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]; WS=ROOT/'app/workspace'
DATA=Path(__file__).with_name('medical_supplement.json')
SHA=lambda b: hashlib.sha256(b).hexdigest()
def js(obj):return (json.dumps(obj,ensure_ascii=False,indent=2)+'\n').encode()
def field(key,label,x0,y0,x1,y1,w,h, kind='text', semantic='',n=0):
    return dict(id=key,label=label,semantic_key=semantic,page=n,kind=kind,
                box=dict(x=round(x0/w,7),y=round(y0/h,7),width=round((x1-x0)/w,7),height=round((y1-y0)/h,7)),
                font_size=round(max(6,min(11,(y1-y0)/h*842*.70)),1),max_length=1000 if kind=='multiline' else 240,required=False)
def structured(spec):
    """An institution template for a prescribed set of data, not a federal facsimile."""
    doc=pdf.open();fs=[];font=WS/'fonts/LiberationSerif-Regular.ttf'
    for n,rows in enumerate(spec['groups']):
        page=doc.new_page(width=595,height=842)
        def text(x,y,value,size):page.insert_text((x,y),value,fontname='PaperSerif',fontfile=str(font),fontsize=size)
        text(36,44,spec['heading'],19)
        text(36,66,'Форма медицинской организации   •   '+str(n+1)+' / '+str(len(spec['groups'])),9)
        step=min(80,704/len(rows))
        for j,raw in enumerate(rows):
            raw=[raw] if isinstance(raw,str) else raw
            label=raw[0];kind=raw[1] if len(raw)>1 else 'multiline';sem=raw[2] if len(raw)>2 else ''
            y=96+j*step;text(38,y,label,9);bottom=y+step-12
            fs.append(field('s_p%d_%02d'%(n,j),label,38,y+5,557,bottom,595,842,kind,sem,n))
            if kind!='protected':page.draw_line((38,bottom+1),(557,bottom+1),color=(.55,.55,.55),width=.45)
        text(36,817,'Локальный макет. Подлежит проверке и оформлению уполномоченным специалистом.',8)
    doc.subset_fonts();out=doc.tobytes(garbage=4,deflate=True,no_new_id=True);doc.close();return out,fs

def freeform(spec):
    doc=pdf.open();p=doc.new_page(width=595,height=842);fs=[]; font=WS/'fonts/LiberationSerif-Regular.ttf'
    def text(x,y,t,size=11):p.insert_text((x,y),t,fontname='LiberationSerif',fontfile=str(font),fontsize=size)
    def entry(id,label,x,y,right,bottom,kind='text',semantic=''):
        text(x,y,label,9)
        fs.append(field(id,label,x,y+4,right,bottom,595,842,kind,semantic));p.draw_line((x,bottom+1),(right,bottom+1),color=(.35,.35,.35),width=.45)
    def protected(id,label,x,y,right,bottom):
        text(x,y,label,9);fs.append(field(id,label,x,y+4,right,bottom,595,842,'protected'))
    protected('orgstamp','Штамп медицинской организации',38,44,205,113)
    entry('clinic','Медицинская организация',230,44,558,76,'text','clinic.name')
    entry('clinicaddress','Адрес медицинской организации',230,95,558,118,'text','clinic.address')
    text(38,163,spec['heading'],19)
    entry('number','Номер документа' if spec.get('variant') else 'Номер справки',38,190,220,213)
    entry('issued','Дата выдачи',250,190,558,213,'date')
    entry('patient','Фамилия, имя, отчество пациента (при наличии)',38,240,558,270,'text','patient.full_name')
    entry('birth','Дата рождения',38,296,220,318,'date','patient.birth_date')
    entry('recipient','Куда представляется (при необходимости)',250,296,558,318)
    for i,caption in enumerate(spec['labels']):
        y=350+i*81;entry('content'+str(i),caption,38,y,558,y+63,'multiline')
    entry('role','Должность медицинского работника',38,624,220,646)
    entry('practitioner','Фамилия, имя, отчество медицинского работника',250,624,558,646,'text','doctor.name')
    if spec.get('variant')=='conclusion':
        text(38,690,'Подписи участников заключения и руководителя: см. лист 2.',10)
    else:
        protected('sign','Подпись',38,689,182,757)
        if spec.get('variant')!='extract':protected('personalseal','Личная печать врача',219,689,355,757)
        protected('orgseal','Печать медицинской организации (при наличии)',366,689,560,757)
    text(38,815,'Макет медицинской организации • свободная форма',8)
    if spec.get('variant')=='conclusion':
        start=len(fs);p=doc.new_page(width=595,height=842)
        text(38,60,'Лист подписей к медицинскому заключению',18)
        entry('decisionnumber','Номер заключения',38,98,245,126)
        entry('decisiondate','Дата заключения',295,98,557,126,'date')
        for i,caption in enumerate(['Врач-специалист','Врач-специалист','Врач-специалист','Врач-специалист','Руководитель медицинской организации']):
            y=173+i*86
            entry('person'+str(i),caption+': должность и ФИО',38,y,385,y+48)
            protected('sign'+str(i),'Подпись',414,y,557,y+48)
        protected('orgseal','Печать медицинской организации (при наличии)',38,645,320,738)
        text(38,805,'Для коллегиального решения прикладывается лист со всеми требуемыми подписями.',9)
        for item in fs[start:]:item['page']=1
    doc.subset_fonts();out=doc.tobytes(garbage=4,deflate=True,no_new_id=True);doc.close();return out,fs
def main(raw):
    specs=json.loads(DATA.read_text()); entries=[];members={}
    for spec in specs:
        id=spec['id']; fields=[]
        if 'publisher' in spec:
            src=raw/(spec['key']+'.pdf'); data=src.read_bytes()
            if SHA(data)!=spec['original_sha256']:raise ValueError('Исходник изменился: '+str(src))
            with pdf.open(stream=data,filetype='pdf') as d, pdf.open() as out:
                if spec['pages']==list(range(1,len(d)+1)): blank=data
                else:
                    for i,n in enumerate(spec['pages']):
                        region=spec.get('page_regions',[None]*len(spec['pages']))[i]
                        if region:
                            srcpage=d[n-1];clip=pdf.Rect(*region)*(srcpage.rect.width/780)
                            target=out.new_page(width=srcpage.rect.width,height=srcpage.rect.height)
                            target.show_pdf_page(clip,d,n-1,clip=clip)
                        else:out.insert_pdf(d,from_page=n-1,to_page=n-1)
                    if spec.get('rotation'):
                        for page in out:
                            page.set_rotation((page.rotation+spec['rotation'])%360);page.remove_rotation()
                    blank=out.tobytes(garbage=4,deflate=True,no_new_id=True)
                for i,(n,items) in enumerate(zip(spec['pages'],spec['fields'],strict=True)):
                    pg=d[n-1];
                    if spec.get('rotation'):pg.set_rotation((pg.rotation+spec['rotation'])%360)
                    h=round(pg.rect.height*780/pg.rect.width)
                    for j,r in enumerate(items):
                        label,x,y,X,Y,*other=r; kind=other[0] if other else 'text'; sem=other[1] if len(other)>1 else ''
                        fid=other[2] if len(other)>2 else 'm_p%d_%03d'%(i,j)
                        fields.append(field(fid,label,x,y,X,Y,780,h,kind,sem,i))
            filename=spec['key']+'.pdf'; members['sources/'+filename]=data
            note=spec.get('note','Исходный бланк из указанной публикации. Клинические выводы, допуск и подписи не проставляются автоматически.')
        else:
            blank,fields=(structured(spec) if spec.get("variant")=="structured" else freeform(spec));filename=id+'.pdf';data=blank;members['sources/'+filename]=blank
            note='Локальный макет произвольной формы, не утвержденный образец приложения к приказу. Выдаётся по проверенной медицинской документации и оформляется медицинской организацией. Не заменяет СЭМД или специальную форму.'
        members['files/'+id+'.pdf']=blank
        with pdf.open(stream=blank,filetype='pdf') as d:
            np=len(d);pix=d[0].get_pixmap(matrix=pdf.Matrix(.6,.6),alpha=False);buf=BytesIO();Image.frombytes('RGB',(pix.width,pix.height),pix.samples).save(buf,'WEBP',quality=76);members['previews/'+id+'.webp']=buf.getvalue()
        rec=dict(id=id,code=spec['code'],short_title=spec['short'],title=spec['title'],category=spec.get('category','Справки'),aliases=spec.get('aliases',[]),description=spec['title'],
                 status='verified' if 'publisher' in spec else 'local',status_label=spec.get('status','Макет свободной формы'),order=spec['act'],source_name=spec.get('publisher','Приказ Минздрава РФ • правовое основание, не макет'),source_url=spec['url'],source_file=filename,original_source_file=filename,source_pages=spec.get('pages',list(range(1,np+1))),pages=np,checked_at='2026-12-11',note=note,original_sha256=SHA(data),source_sha256=SHA(data),sha256=SHA(blank),region=spec.get('region','Общероссийские'),scope=spec.get('scope','federal' if 'publisher' in spec else 'clinic'))
        entries.append(rec);(WS/'form_layout_curated'/(id+'.json')).write_bytes(js(dict(pdf_sha256=SHA(blank),revision=1,fields=fields)))
    members['catalog_202612.json']=js(entries)
    dest=ROOT/'app/library.supplement.bundle.tar.xz';tmp=dest.with_suffix('.tmp')
    with tarfile.open(tmp,'w:xz',preset=3) as tar:
        for k,v in sorted(members.items()):
            header=tarfile.TarInfo(k);header.size=len(v);header.mode=0o644;tar.addfile(header,BytesIO(v))
    tmp.replace(dest);print(f'{len(entries)} форм, {sum(v["pages"] for v in entries)} страниц; архив {dest.stat().st_size:,} байт.')
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('originals',type=Path);main(a.parse_args().originals)
