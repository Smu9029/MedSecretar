"""Editable overlays for every library PDF. ML writes proposals, never signatures."""
import hashlib, json, re
from pathlib import Path
from functools import lru_cache
from typing import Literal
import pymupdf as fitz
from fastapi import Depends, HTTPException
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, ConfigDict
from . import form_library, visit_form_fill
from .paper_font import PAPER_FONT

FORBIDDEN = re.compile(r'подпис|печать|штамп|факсим|signature|stamp|seal|barcode|qr.?код|электронн.*ключ', re.I)

MIN_PAPER_FONT_SIZE = 6

class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
class Box(Strict):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)
class OverlayField(Strict):
    id: str = Field(pattern=r'^[a-zA-Z][a-zA-Z0-9_.-]{0,99}$')
    label: str = Field(min_length=1, max_length=200)
    semantic_key: str = Field(default='', max_length=200)
    page: int = Field(ge=0)
    box: Box
    kind: Literal['text','multiline','date','number','checkbox','underline','protected'] = 'text'
    font_size: float = Field(default=10, ge=6, le=20)
    max_length: int = Field(default=1000, ge=1, le=10000)
    required: bool = False
class DraftBody(Strict):
    expected_version: int = Field(ge=1)
    fields: list[OverlayField] = Field(max_length=3000)
    values: dict[str, str | bool] = Field(default_factory=dict, max_length=3000)
    layout_reviewed: bool = False
    reviewed: bool = False
    replaced_suggestions: list[str] = Field(default_factory=list, max_length=3000)
class Candidate(Strict):
    field_id: str = Field(max_length=100)
    value: str | bool
    confidence: float = Field(ge=0, le=1)
    evidence: list[str] = Field(min_length=1, max_length=30)
class ProposalBody(Strict):
    expected_version: int = Field(ge=1)
    template_sha256: str = Field(pattern=r'^[a-f0-9]{64}$')
    pdf_sha256: str = Field(pattern=r'^[a-f0-9]{64}$')
    model_id: str = Field(min_length=1, max_length=200)
    candidates: list[Candidate] = Field(max_length=3000)
class AcceptBody(Strict):
    expected_version: int = Field(ge=1)
    field_ids: list[str] = Field(min_length=1, max_length=3000)

def schema_hash(fields):
    return hashlib.sha256(json.dumps(fields,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def is_protected(f):
    return f['kind']=='protected' or bool(FORBIDDEN.search(f['label']+' '+f.get('semantic_key','')+' '+f['id']))
def validate_fields(fields, pages):
    ids=set()
    protected_by_page={}
    editable=[]
    for f in fields:
        b=f['box']
        if f['id'] in ids or f['page']>=pages or b['x']+b['width']>1.000001 or b['y']+b['height']>1.000001:
            raise HTTPException(422,'Повтор поля или область за пределами страницы')
        if f['kind']=='underline' and not re.fullmatch(r'choice_p\d+_[a-z0-9_]+_\d+', f['id']):
            raise HTTPException(422,'Некорректная группа вариантов')
        ids.add(f['id'])
        if is_protected(f):
            if f['kind']!='protected':
                raise HTTPException(422,'Подписи, печати и подтверждения должны быть защищёнными областями')
            protected_by_page.setdefault(f['page'],[]).append(b)
        else:
            editable.append(f)
    for f in editable:
        b=f['box']
        for p in protected_by_page.get(f['page'],()):
            if min(b['x']+b['width'],p['x']+p['width'])>max(b['x'],p['x']) and min(b['y']+b['height'],p['y']+p['height'])>max(b['y'],p['y']):
                raise HTTPException(422,'Поле пересекает защищённую область')
def validate_values(fields, values):
    if sum(len(str(v)) for v in values.values())>200000:raise HTTPException(422,'Слишком большой объём данных бланка')
    allowed={f['id']:f for f in fields}
    selected_groups=set()
    for key,value in values.items():
        if key not in allowed:raise HTTPException(422,'Неизвестное поле: '+key)
        f=allowed[key]
        if is_protected(f):raise HTTPException(422,'Защищённые области не заполняются')
        if f['kind'] in ('checkbox','underline'):
            if type(value) is not bool:raise HTTPException(422,'Отметка должна иметь значение true/false')
            if value and (f['kind']=='underline' or visit_form_fill.sex_option(f)):
                group='patient.sex' if visit_form_fill.sex_option(f) else key.rsplit('_',1)[0]
                if group in selected_groups:raise HTTPException(422,'Для группы выберите только один вариант')
                selected_groups.add(group)
        else:
            if not isinstance(value,str) or len(value)>f['max_length'] or any(ord(c)<32 and c not in '\n\t' for c in value):raise HTTPException(422,'Некорректный текст поля: '+key)
            if value and f['kind']=='number' and not re.fullmatch(r'-?\d+(?:[.,]\d+)?',value):raise HTTPException(422,'Некорректное число: '+key)
            if value and f['kind']=='date':
                from datetime import date
                try:
                    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',value):raise ValueError('ISO date required')
                    date.fromisoformat(value)
                except ValueError:raise HTTPException(422,'Дата должна быть в формате YYYY-MM-DD')
@lru_cache(maxsize=1)
def predefined_layouts():
    path=Path(__file__).with_name('form_layouts.json')
    return json.loads(path.read_text()) if path.exists() else {'revision':0,'forms':{}}

def source_protected_fields(form_id):
    return [f for f in template(form_id)['fields'] if is_protected(f)]

@lru_cache(maxsize=64)
def native_layout(form_id, pdf_sha256):
    path=form_library.LIBRARY/'files'/(form_id+'.pdf')
    fields=[]; pages=[]
    with fitz.open(path) as doc:
        for i,page in enumerate(doc):
            pages.append(dict(page=i,width=page.rect.width,height=page.rect.height,rotation=page.rotation))
            for j,w in enumerate(page.widgets() or []):
                rect=w.rect*page.rotation_matrix
                label=(w.field_label or w.field_name or f'Поле {j+1}')[:200]
                field=dict(id=f'p{i}_widget{j}',label=label,semantic_key='',page=i,box=dict(x=rect.x0/page.rect.width,y=rect.y0/page.rect.height,width=rect.width/page.rect.width,height=rect.height/page.rect.height),kind='checkbox' if w.field_type==fitz.PDF_WIDGET_TYPE_CHECKBOX else 'text',font_size=10,max_length=1000,required=False)
                if w.field_type==fitz.PDF_WIDGET_TYPE_SIGNATURE or w.field_flags & 1 or FORBIDDEN.search(label):field['kind']='protected'
                fields.append(field)
    return fields,pages

@lru_cache(maxsize=128)
def _load_curated_layout(path, mtime_ns):
    return json.loads(path.read_text())


def curated_layout(form_id):
    path = Path(__file__).with_name('form_layout_curated') / (form_id + '.json')
    try:
        version = path.stat().st_mtime_ns
    except FileNotFoundError:
        return None
    return _load_curated_layout(path, version)


@lru_cache(maxsize=128)
def _load_paper_calibration(path, version):
    return json.loads(path.read_text())


def paper_fields_hash(fields):
    return schema_hash(sorted(fields, key=lambda field: field["id"]))


def paper_calibration(t):
    path=Path(__file__).with_name("form_paper_calibration")/(t["form_id"]+".json")
    if not path.is_file():
        return {}
    measured=_load_paper_calibration(path,path.stat().st_mtime_ns)
    if measured["pdf_sha256"] != t["pdf_sha256"]:
        return {}
    # Saving can reorder protected fields without changing the layout.
    if measured.get("paper_fields_sha256") != paper_fields_hash(t["fields"]):
        return {}
    return measured["fields"]

def calibrated_fields(t):
    return paper_calibration(t)


@lru_cache(maxsize=160)
def _immutable_pdf_digest(path, mtime_ns, ctime_ns, size):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _pdf_digest(path):
    stat=path.stat()
    return _immutable_pdf_digest(path, stat.st_mtime_ns, stat.st_ctime_ns, stat.st_size)


def template(form_id, *, baseline=False):
    f=form_library.form_by_id(form_id)
    path=form_library.LIBRARY/'files'/(f['id']+'.pdf')
    actual=_pdf_digest(path)
    if actual!=f['sha256']:raise HTTPException(409,'PDF изменился: сначала обновите каталог и разметку')
    native,pages=native_layout(form_id,actual)
    curated=None if baseline else curated_layout(form_id)
    presets={} if curated else predefined_layouts()
    preset=curated or presets['forms'].get(form_id)
    fields=list(native)
    if preset:
        if preset['pdf_sha256']!=actual:raise HTTPException(409,'Разметка относится к другой версии PDF')
        if curated:
            new_ids={field['id'] for field in curated['fields']}
            fields=[field for field in fields if field['id'] not in new_ids]
        fields.extend(preset['fields'])
    validate_fields(fields,len(pages))
    result=dict(schema_version='1.1',form_id=form_id,pdf_sha256=actual,pages=pages,fields=fields,
                template_sha256=schema_hash(fields),layout_revision=curated['revision'] if curated else presets['revision'] if preset else 0,
                layout_reviewed=False,coverage='curated' if curated else 'predefined' if preset else 'native_widgets_only' if fields else 'unmapped')
    result['paper_metrics']=paper_calibration(result)
    return result


def refresh_unedited_visit_layout(payload):
    """Project a verified layout over generated visit drafts without rewriting their stored values."""
    prior=payload['template']
    if not payload.get('encounter_id') or payload.get('reviewed') or prior.get('layout_reviewed'):
        return payload
    form_id=prior['form_id']
    curated=curated_layout(form_id)
    if not curated or prior['pdf_sha256']!=curated['pdf_sha256'] or prior.get('layout_revision',0)>=curated['revision']:
        return payload
    baseline=template(form_id,baseline=True)
    ordered=lambda fields: sorted(fields,key=lambda f:f['id'])
    if ordered(prior['fields'])!=ordered(baseline['fields']):
        return payload
    current=template(form_id)
    first={f['id']:f for f in prior['fields']}
    latest={f['id']:f for f in current['fields']}
    original_values=payload.get('values',{})
    known=visit_form_fill.PINNED_FIELDS.get(form_id,{})
    def compatible(identity):
        old=first.get(identity)
        new=latest.get(identity)
        if not old or not new or is_protected(old) or is_protected(new) or old['kind']!=new['kind'] or old['page']!=new['page']:
            return False
        key=known.get(identity)
        from_key=key or visit_form_fill.field_key(old)
        to_key=visit_form_fill.field_key(new)
        a,b=old['box'],new['box']
        # Never move entered clinical content under a different label by coincidence.
        overlap=min(a['x']+a['width'],b['x']+b['width'])>max(a['x'],b['x']) and min(a['y']+a['height'],b['y']+b['height'])>max(a['y'],b['y'])
        return (bool(from_key) and from_key==to_key) or (overlap and old['label']==new['label'])
    for identity,val in original_values.items():
        if val not in ('',False,None) and not compatible(identity):
            return payload
    if any(not compatible(identity) for identity in payload.get('proposals',{})):
        return payload
    # Empty input placeholders on removed automatic boxes are not recorded medical content.
    projected={key:val for key,val in original_values.items() if key in latest and not is_protected(latest[key])}
    try:
        validate_values(current['fields'],projected)
        for identity,proposal in payload.get('proposals',{}).items():
            validate_suggestion(current['fields'],proposal)
    except HTTPException:
        return payload
    return {**payload,'template':current,'values':projected,
            'provenance':{key:val for key,val in payload.get('provenance',{}).items() if key in projected or key in payload.get('proposals',{})}}


def field_rect(field, page):
    b=field['box']
    return fitz.Rect(b['x']*page.rect.width,b['y']*page.rect.height,
                     (b['x']+b['width'])*page.rect.width,(b['y']+b['height'])*page.rect.height)

def place_form_text(page, field, value, commit=False, *, metric=None, stroke=0):
    """Same fit logic for automatic candidates and the exported sheet."""
    if field['kind']=='date':
        value='.'.join(value.split('-')[::-1])
    rect=field_rect(field,page)
    ink = {"render_mode": 2, "border_width": stroke, "fill": (0, 0, 0)} if stroke else {}
    if metric and "\n" not in value and "\r" not in value:
        baseline,size=metric[:2]
        x=metric[2] if len(metric)>2 and metric[2] is not None else rect.x0
        if not (rect.y0+3 <= baseline <= rect.y1+.7):
            return False
        width = rect.x1 - x - stroke * size / 2
        text_width = paper_typeface().text_length(value, fontsize=size)
        min_scale = metric[4] if len(metric) > 4 else 1
        scale = 1
        if text_width > width:
            fit = (width - 0.2) / text_width
            scale = max(min_scale, fit)
            size *= fit / scale
        if size < MIN_PAPER_FONT_SIZE:
            return False
        if commit:
            origin = fitz.Point(x, baseline)
            morph = (origin, fitz.Matrix(scale, 1)) if scale < 1 else None
            page.insert_text(origin, value, fontname='priem', fontsize=size, color=(0,0,0), morph=morph, **ink)
        return True
    size=field['font_size']
    while size >= MIN_PAPER_FONT_SIZE:
        shape=page.new_shape()
        remaining=shape.insert_textbox(rect,value,fontname='priem',fontsize=size,lineheight=1.05,color=(0,0,0),**ink)
        if remaining>=0:
            if commit:
                shape.commit()
            return True
        size-=.5
    return False

@lru_cache(maxsize=1)
def paper_typeface():
    return fitz.Font(fontfile=str(PAPER_FONT))


def validate_suggestion(fields, candidate):
    validate_values(fields, {candidate['field_id']:candidate['value']})


def seed_visit_draft(t, visit, patient, profile, signer=None, locked=frozenset()):
    # Blank scratch pages, no rasterization and no intermediate copies written to disk.
    measured=calibrated_fields(t)
    with fitz.open() as scratch:
        dimensions={}
        def fits(field,value):
            nominal=t['pages'][field['page']]
            key=(nominal['width'],nominal['height'])
            if key not in dimensions:
                page=scratch.new_page(width=key[0],height=key[1])
                page.insert_font(fontname='priem',fontfile=str(PAPER_FONT))
                dimensions[key]=page.number
            metric = measured.get(field['id'])
            paper = scratch[dimensions[key]]
            return place_form_text(paper, field, value, metric=metric, stroke=paper_stroke(metric))
        original={f['id']:f for f in template(t['form_id'])['fields']}
        def unavailable(field):
            return is_protected(field) or field != original.get(field['id'])
        return visit_form_fill.seeded_values(t,visit,patient,profile,unavailable,fits,signer,locked)

@lru_cache(maxsize=1)
def equivalent_pdf_glyphs():
    font = paper_typeface()
    for_ascii=((0x20,0xa0),(0x2d,0xad))
    return [(g, ascii_code, alternate) for ascii_code,alternate in for_ascii
            if (g:=font.has_glyph(ascii_code)) and g==font.has_glyph(alternate)]


def normalize_font_copy_text(doc, xref):
    # The bundled face can share glyphs for hyphen/soft hyphen and
    # space/NBSP. MuPDF chooses the second Unicode value in its generated
    # CMap, which makes copied/searchable insurance numbers look corrupted.
    typ, ref=doc.xref_get_key(xref,"ToUnicode")
    if typ!="xref":
        return
    target=int(ref.split()[0])
    cmap=doc.xref_stream(target)
    fixed=cmap
    for glyph,ascii_code,alternate in equivalent_pdf_glyphs():
        fixed=re.sub(
            rb"(?im)^<%04x>[ \t]+<%04x>[ \t]*$"%(glyph,alternate),
            b"<%04x> <%04x>"%(glyph,ascii_code),fixed,
        )
    if fixed!=cmap:
        doc.update_stream(target,fixed)


def paper_stroke(metric):
    return metric[3] if metric and len(metric) > 3 else 0


def render(draft, preview=False):
    if not preview and not draft['reviewed']:raise HTTPException(409,'Перед экспортом врач должен проверить заполнение')
    t=draft['template']; validate_fields(t['fields'],len(t['pages']));validate_values(t['fields'],draft['values'])
    path=form_library.LIBRARY/'files'/(t['form_id']+'.pdf')
    if _pdf_digest(path)!=t['pdf_sha256']:raise HTTPException(409,'Изменился исходный бланк')
    calibrated = calibrated_fields(t)
    measured=(draft.get("print_metrics") or {}) if draft.get("encounter_id") and draft["reviewed"] else calibrated
    original=fitz.open(path); out=fitz.open(); mapped=set()
    for i,src in enumerate(original):
        page=out.new_page(width=src.rect.width,height=src.rect.height)
        # Keep the original image resolution on flat scans. Interactive or rotated
        # originals still use the normalized background shared with the editor.
        if (not src.rotation and not src.first_widget and not src.first_annot
                and src.get_images() and not src.get_text("blocks", flags=0)):
            page.show_pdf_page(page.rect, original, i)
        else:
            page.insert_image(page.rect,pixmap=src.get_pixmap(matrix=fitz.Matrix(2,2),alpha=False))
        font_xref=page.insert_font(fontname='priem',fontfile=str(PAPER_FONT))
        if font_xref not in mapped:
            normalize_font_copy_text(out,font_xref)
            mapped.add(font_xref)
        for f in t['fields']:
            if f['page']!=i or is_protected(f):continue
            value=draft['values'].get(f['id'],'')
            if value in ('',False):continue
            if f['kind']=='checkbox':
                rect=field_rect(f,page)
                inset=min(rect.width,rect.height)*.2
                page.draw_line((rect.x0+inset,rect.y0+inset),(rect.x1-inset,rect.y1-inset),width=1)
                page.draw_line((rect.x1-inset,rect.y0+inset),(rect.x0+inset,rect.y1-inset),width=1)
            elif f['kind']=='underline':
                rect=field_rect(f,page)
                y=rect.y1-min(.4,rect.height*.025)
                page.draw_line((rect.x0,y),(rect.x1,y),width=.65)
            elif not place_form_text(page, f, value, commit=True, metric=measured.get(f['id']),
                                     stroke=paper_stroke(calibrated.get(f['id']))):
                raise HTTPException(422,'Текст не помещается: '+f['label']+'. Увеличьте поле или сократите текст.')
        if preview and not draft['reviewed']:
            page.insert_text((16,18),'ЧЕРНОВИК · НЕ ПРОВЕРЕН ВРАЧОМ',fontname='priem',fontsize=8,color=(.6,.1,.1))
    out.subset_fonts()
    data=out.tobytes(garbage=4,deflate=True);out.close();original.close();return data

def install(app, db, require_user, audit, uid, now, get_encounter, get_patient):
    @app.get("/api/fonts/paper-serif-2.1.5.ttf", include_in_schema=False)
    def document_font():
        return FileResponse(PAPER_FONT, media_type="font/ttf")

    with db() as c:
        c.execute('CREATE TABLE IF NOT EXISTS form_drafts(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),form_id TEXT NOT NULL,version INTEGER NOT NULL,payload TEXT NOT NULL,updated TEXT NOT NULL)')
        if 'encounter_id' not in {row['name'] for row in c.execute('PRAGMA table_info(form_drafts)')}:
            c.execute('ALTER TABLE form_drafts ADD COLUMN encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE')
        c.execute('CREATE INDEX IF NOT EXISTS form_drafts_visit ON form_drafts(user_id,encounter_id,form_id)')
    def read(c,id,user):
        row=c.execute('SELECT * FROM form_drafts WHERE id=? AND user_id=?',(id,user)).fetchone()
        if not row:raise HTTPException(404,'Черновик не найден')
        payload=json.loads(row['payload'])
        if row['encounter_id'] and payload.get('patient_id'):
            current=c.execute('SELECT patient_id FROM encounters WHERE id=?',(row['encounter_id'],)).fetchone()
            if not current or payload['patient_id']!=current['patient_id']:
                raise HTTPException(404,'Черновик не относится к текущему пациенту')
        payload=refresh_unedited_visit_layout(payload)
        t=payload['template']
        t.pop('paper_fonts', None)  # Older drafts stored the per-page system font names.
        t['paper_metrics']=paper_calibration(t)
        if payload.get('encounter_id') and not payload.get('reviewed'):
            prior=payload.get('provenance',{})
            for field in payload['template']['fields']:
                key=field['id']
                if (prior.get(key,{}).get('source')=='visit_record'
                    and visit_form_fill.sensitive_field(field)
                    and key in payload.get('values',{})):
                    payload['values'].pop(key)
                    prior.pop(key,None)
                    # Refresh recomputes from the current patient, never from old stored digits.
                    payload.pop('visit_sources',None)
        return dict(id=row['id'],version=row['version'],updated=row['updated'],**payload)
    def check_version(d,expected):
        if d['version']!=expected:raise HTTPException(409,'Черновик изменён в другом окне.')
    def visit_sources(visit,patient,profile):
        data=[visit['patient_id'],visit['input_version'],visit['card'],visit['date'],
              patient.get('name'),patient.get('birth_date'),patient.get('provisional'),
              patient.get('document_details') or {},
              profile.get('doctor_name'),profile.get('clinic_name'),
              profile.get('clinic_address'),profile.get('clinic_ogrn'), profile.get('position'), 'visit-bindings-v3']
        return hashlib.sha256(json.dumps(data,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    def write_payload(d):
        payload={k:v for k,v in d.items() if k not in ['id','version','updated']}
        payload['template']={k:v for k,v in payload['template'].items() if k!='paper_metrics'}
        return json.dumps(payload,ensure_ascii=False)

    def save(c,d,user,expected,action):
        check_version(d,expected)
        d['version']+=1;d['updated']=now()
        c.execute('UPDATE form_drafts SET version=?,payload=?,updated=? WHERE id=? AND user_id=?',(d['version'],write_payload(d),d['updated'],d['id'],user));audit(c,action,d['id']);return d
    def reusable(form_id,user):
        base=template(form_id)
        with db() as c:
            rows=c.execute('SELECT payload FROM form_drafts WHERE form_id=? AND user_id=? AND encounter_id IS NULL ORDER BY updated DESC',(form_id,user)).fetchall()
        for row in rows:
            t=json.loads(row['payload'])['template']
            if t['layout_reviewed'] and t['pdf_sha256']==base['pdf_sha256'] and t.get('layout_revision',0)>=base.get('layout_revision',0):
                return t
        return base
    @app.get('/api/library/{form_id}/template')
    def get_template(form_id:str,user=Depends(require_user)):return reusable(form_id,user)
    @app.get('/api/encounters/{encounter_id}/form-drafts')
    def visit_drafts(encounter_id:str,user=Depends(require_user)):
        with db() as c:
            patient_id=get_encounter(c,encounter_id)['patient_id']
            return [dict(r) for r in c.execute(
                '''SELECT id,form_id,updated,version,json_extract(payload,'$.reviewed') AS reviewed
                   FROM form_drafts WHERE user_id=? AND encounter_id=?
                     AND COALESCE(json_extract(payload,'$.patient_id'),?)=?
                   ORDER BY updated DESC''',
                (user,encounter_id,patient_id,patient_id))]
    @app.get('/api/library/{form_id}/drafts')
    def list_drafts(form_id:str,encounter_id:str|None=None,user=Depends(require_user)):
        form_library.form_by_id(form_id)
        with db() as c:
            patient_id=get_encounter(c,encounter_id)['patient_id'] if encounter_id else None
            return [dict(r) for r in c.execute(
                '''SELECT id,version,updated FROM form_drafts
                   WHERE form_id=? AND user_id=? AND encounter_id IS ?
                     AND COALESCE(json_extract(payload,'$.patient_id'),?) IS ?
                   ORDER BY updated DESC''',
                (form_id,user,encounter_id,patient_id,patient_id))]
    @app.post('/api/library/{form_id}/drafts')
    def create(form_id:str,encounter_id:str|None=None,expected_input_version:int|None=None,user=Depends(require_user)):
        t=template(form_id) if encounter_id else reusable(form_id,user)
        payload=dict(template=t,values={},proposals={},provenance={},reviewed=False)
        id=uid();time=now()
        with db() as c:
            if encounter_id:
                visit=get_encounter(c,encounter_id)
                if visit['input_version']!=expected_input_version:
                    raise HTTPException(409,'Приём изменился. Обновите сведения перед заполнением бланка.')
                patient=get_patient(c,visit['patient_id'])
                profile=json.loads(c.execute("SELECT value FROM settings WHERE key='profile'").fetchone()['value'])
                values,proposals,provenance=seed_visit_draft(t,visit,patient,profile)
                validate_values(t['fields'],values)
                for candidate in proposals.values():
                    validate_suggestion(t['fields'],candidate)
                payload.update(values=values,proposals=proposals,provenance=provenance,encounter_id=encounter_id,
                               patient_id=visit['patient_id'],visit_sources=visit_sources(visit,patient,profile))
            c.execute('INSERT INTO form_drafts(id,user_id,form_id,version,payload,updated,encounter_id) VALUES(?,?,?,?,?,?,?)',
                      (id,user,form_id,1,write_payload(payload),time,encounter_id))
            audit(c,'visit_form_created' if encounter_id else 'blank_draft_created',id)
        return dict(id=id,version=1,updated=time,**payload)
    @app.get('/api/form-drafts/{id}')
    def get(id:str,user=Depends(require_user)):
        with db() as c:return read(c,id,user)
    @app.post('/api/form-drafts/{id}/refresh-visit')
    def refresh_visit(id:str, signer:Literal['patient','representative']|None=None,
                      expected_version:int|None=None, user=Depends(require_user)):
        with db() as c:
            d=read(c,id,user)
            if not d.get('encounter_id') or d['reviewed']:
                return d
            visit=get_encounter(c,d['encounter_id'])
            patient=get_patient(c,visit['patient_id'])
            profile=json.loads(c.execute("SELECT value FROM settings WHERE key='profile'").fetchone()['value'])
            sources=visit_sources(visit,patient,profile)
            role_changed=signer is not None and signer!=d.get('signer')
            if role_changed:
                check_version(d,expected_version)
                roles=visit_form_fill.SIGNER_FIELDS.get(d['template']['form_id'],{})
                if not roles.get(signer):
                    raise HTTPException(422,'Выбор подписанта для этого бланка недоступен')
                affected=set().union(*roles.values())
                if any(d['values'].get(i) for i in affected):
                    raise HTTPException(409,'Перед сменой подписанта очистите заполненные данные подписанта и пациента.')
                d['signer']=signer
                d['rejected_visit_fields']=[i for i in d.get('rejected_visit_fields',[]) if i not in affected]
                for i in affected:
                    d['values'].pop(i,None)
            if not role_changed and sources==d.get('visit_sources'):
                return d
            fields=d['template']['fields']
            # Never replace typed/cleared values or accepted/rejected suggestions.
            # Only earlier automatic values and unreviewed visit suggestions are replaceable.
            old_values=d['values']; old_provenance=d.get('provenance',{})
            own={'visit_record','visit_confirmed'}
            locked_manual={k for k in old_values if old_provenance.get(k,{}).get('source') not in own|{'patient_record_reviewed'}}
            locked_manual.update(d.get('rejected_visit_fields',[]))
            locked_manual.update(k for k,p in d['proposals'].items() if p.get('model_id') not in ('visit_review','patient_record_review'))
            sex_ids={f['id'] for f in fields if visit_form_fill.sex_option(f)}
            if sex_ids & locked_manual:
                locked_manual.update(sex_ids)
            # If one line was edited, preserve the rest of the paragraph as well.
            for group in visit_form_fill.WRITING_LINES.get(d['template']['form_id'],[]):
                if locked_manual.intersection(group):
                    locked_manual.update(group)
            groups=visit_form_fill.REVIEW_GROUPS.get(d['template']['form_id'],[])
            for group in groups:
                if locked_manual.intersection(group):
                    locked_manual.update(group)
            values,proposals,provenance=seed_visit_draft(d['template'],visit,patient,profile,d.get('signer'),locked_manual)
            changed_parts=set()
            for group in groups:
                if any(old_values.get(i) != proposals.get(i,{}).get('value') for i in group):
                    changed_parts.update(group)
            def still_current(key,value):
                if key in locked_manual:
                    return True
                source=old_provenance.get(key,{}).get('source')
                if source=='patient_record_reviewed':
                    # A different registry/record value goes back to review.
                    # Never silently replace a confirmed number or address.
                    return key not in changed_parts and proposals.get(key,{}).get('value')==value
                return source not in own
            keep={k:v for k,v in old_values.items() if still_current(k,v)}
            keep_proposals={k:p for k,p in d['proposals'].items() if p.get('model_id') not in ('visit_review','patient_record_review')}
            locked=set(keep)|set(keep_proposals)|set(d.get('rejected_visit_fields',[]))
            synced={k:v for k,v in values.items() if k not in locked}
            suggestions={k:p for k,p in proposals.items() if k not in locked}
            merged={**synced,**keep}
            validate_values(fields,merged)
            for identity,p in suggestions.items():
                validate_suggestion(fields,p)
            d.update(values=merged,proposals={**suggestions,**keep_proposals},
                     provenance={**{k:provenance[k] for k in synced},
                                 **{k:old_provenance[k] for k in keep if k in old_provenance}},
                     visit_sources=sources)
            return save(c,d,user,d['version'],'visit_form_refreshed')
    @app.put('/api/form-drafts/{id}')
    def update(id:str,body:DraftBody,user=Depends(require_user)):
        with db() as c:
            d=read(c,id,user);check_version(d,body.expected_version);fields=[f.model_dump() for f in body.fields]
            if d['template'].get('coverage')=='curated' and sorted(fields,key=lambda f:f['id'])!=sorted(d['template']['fields'],key=lambda f:f['id']):
                old=template(d['template']['form_id'],baseline=True)
                if sorted(fields,key=lambda f:f['id'])==sorted(old['fields'],key=lambda f:f['id']):
                    raise HTTPException(409,'Разметка бланка обновилась. Откройте его заново, чтобы увидеть исправленные поля.')
            trusted=source_protected_fields(d['template']['form_id'])
            trusted_ids={f['id'] for f in trusted}
            fields=[f for f in fields if f['id'] not in trusted_ids]+trusted
            validate_fields(fields,len(d['template']['pages']));validate_values(fields,body.values)
            changed=sorted(fields,key=lambda f:f['id'])!=sorted(d['template']['fields'],key=lambda f:f['id'])
            if changed and d.get('encounter_id') and d['proposals']:
                raise HTTPException(422,'Примите или отклоните подсказки перед изменением разметки')
            if changed:d['proposals']={};d['provenance']={}
            replaced=set(body.replaced_suggestions)
            for key in replaced:
                if not d.get('encounter_id') or key not in d['proposals'] or key not in body.values or (isinstance(body.values[key],str) and not body.values[key].strip()):
                    raise HTTPException(422,'Для замены подсказки введите значение поля')
            for key in review_keys(d,replaced):
                d['proposals'].pop(key,None)
            if any(body.values.get(f['id']) for f in fields if visit_form_fill.sex_option(f)):
                for f in fields:
                    if visit_form_fill.sex_option(f) and d['proposals'].get(f['id'],{}).get('model_id')=='patient_record_review':
                        del d['proposals'][f['id']]
            if body.reviewed:
                if not body.layout_reviewed:raise HTTPException(422,'Сначала проверьте разметку и защищённые области')
                for f in fields:
                    if f['required'] and not is_protected(f) and body.values.get(f['id'],'') in ('',False):raise HTTPException(422,'Заполните обязательное поле: '+f['label'])
                if d['proposals']:raise HTTPException(422,'Примите или отклоните оставшиеся ML-предложения')
            for key,value in body.values.items():
                if d['values'].get(key)!=value:d['provenance'][key]={'source':'human','updated':now()}
            d['provenance']={k:v for k,v in d['provenance'].items() if k in body.values}
            d['template'].update(fields=fields,template_sha256=schema_hash(fields),layout_reviewed=body.layout_reviewed,coverage='human_reviewed' if body.layout_reviewed else 'draft',layout_revision=d['template'].get('layout_revision',0))
            d['template']['paper_metrics']=paper_calibration(d['template'])
            d.update(values=body.values,reviewed=body.reviewed)
            if body.reviewed:
                d['print_metrics']=paper_calibration(d['template'])
                render(d,preview=True)
            else:
                d.pop('print_metrics',None)
            return save(c,d,user,body.expected_version,'blank_draft_updated')
    @app.post('/api/form-drafts/{id}/proposals')
    def propose(id:str,body:ProposalBody,user=Depends(require_user)):
        with db() as c:
            d=read(c,id,user);check_version(d,body.expected_version);t=d['template']
            if not t['layout_reviewed'] or body.template_sha256!=t['template_sha256'] or body.pdf_sha256!=t['pdf_sha256']:raise HTTPException(409,'Разметка не проверена или версии не совпадают')
            seen=set()
            for p in body.candidates:
                if p.field_id in seen:raise HTTPException(422,'Повтор предложения')
                seen.add(p.field_id);validate_values(t['fields'],{p.field_id:p.value})
                field=next(f for f in t['fields'] if f['id']==p.field_id)
                form=t['form_id']
                private=visit_form_fill.sensitive_key(visit_form_fill.PINNED_FIELDS.get(form,{}).get(p.field_id))
                if private or visit_form_fill.sensitive_field(field) or any(
                    p.field_id in group for group in visit_form_fill.SIGNER_FIELDS.get(form,{}).values()
                ):
                    raise HTTPException(422,'Реквизиты пациента нельзя получать из подсказок модели')
                if any(len(x)>1000 or not x.strip() for x in p.evidence):raise HTTPException(422,'Некорректные ссылки на источники')
                d['proposals'][p.field_id]={**p.model_dump(), 'model_id':body.model_id,'created':now()}
            d['reviewed']=False
            return save(c,d,user,body.expected_version,'blank_ml_proposed')
    def review_keys(d, ids):
        keys = set(ids)
        for key in ids:
            keys.update(d['proposals'].get(key,{}).get('review_group',[]))
        return sorted(keys)

    @app.post('/api/form-drafts/{id}/accept')
    def accept(id:str,body:AcceptBody,user=Depends(require_user)):
        with db() as c:
            d=read(c,id,user);check_version(d,body.expected_version)
            visit=get_encounter(c,d['encounter_id']) if d.get('encounter_id') else None
            current_sources=None
            if visit and d.get('visit_sources'):
                patient=get_patient(c,visit['patient_id'])
                profile=json.loads(c.execute("SELECT value FROM settings WHERE key='profile'").fetchone()['value'])
                current_sources=visit_sources(visit,patient,profile)
            for key in review_keys(d,body.field_ids):
                if key not in d['proposals']:raise HTTPException(422,'Предложение отсутствует')
                p=d['proposals'][key]
                if visit and p.get('input_version') is not None and (
                    p['input_version']!=visit['input_version'] or
                    (current_sources is not None and current_sources!=d['visit_sources'])
                ):
                    raise HTTPException(409,'Данные приёма изменились. Отклоните устаревшую подсказку или создайте бланк заново.')
                if d.get('encounter_id') and d['values'].get(key) not in (None,'',False):
                    raise HTTPException(409,'В поле уже есть запись. Отклоните подсказку или очистите поле.')
                if p.get('requires_shortening'):
                    raise HTTPException(422,'Значение не помещается. Сократите его вручную.')
                del d['proposals'][key]
                d['values'][key]=p['value']
                d['provenance'][key]=(
                    {'source':'patient_record_reviewed','accepted':now()}
                    if p.get('model_id')=='patient_record_review'
                    else {'source':'ml_accepted_by_human',**p,'accepted':now()}
                )
            validate_values(d['template']['fields'],d['values'])
            d['reviewed']=False;return save(c,d,user,body.expected_version,'blank_ml_accepted')
    @app.post('/api/form-drafts/{id}/reject')
    def reject(id:str,body:AcceptBody,user=Depends(require_user)):
        with db() as c:
            d=read(c,id,user);check_version(d,body.expected_version)
            for key in review_keys(d,body.field_ids):
                if key not in d['proposals']:raise HTTPException(422,'Предложение отсутствует')
                if d.get('encounter_id') and d['proposals'][key].get('model_id') in ('visit_review','patient_record_review'):
                    d['rejected_visit_fields']=sorted(set(d.get('rejected_visit_fields',[]))|{key})
                del d['proposals'][key]
            return save(c,d,user,body.expected_version,'blank_ml_rejected')
    @app.get('/api/form-drafts/{id}/pdf')
    def pdf(id:str,preview:bool=False,user=Depends(require_user)):
        with db() as c:d=read(c,id,user)
        data=render(d,preview)
        with db() as c:audit(c,'blank_preview' if preview else 'blank_export',id)
        return Response(data,media_type='application/pdf',headers={'Content-Disposition':f'inline; filename="filled-{id}.pdf"'})
    @app.delete('/api/form-drafts/{id}')
    def delete(id:str,user=Depends(require_user)):
        with db() as c:
            read(c,id,user);c.execute('DELETE FROM form_drafts WHERE id=? AND user_id=?',(id,user));audit(c,'blank_draft_deleted',id)
        return {'ok':True}
