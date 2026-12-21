"""Public blank-source fidelity + synthetic field, choice, privacy and export tests."""
import copy, hashlib, json
from pathlib import Path
import pymupdf as pdf
import pytest
from fastapi import HTTPException
from app.workspace import form_library as library, form_filling as fill, visit_form_fill

root=Path(__file__).resolve().parents[1]
specs=json.loads((root/'scripts/medical_supplement.json').read_text())
@pytest.mark.parametrize('spec',specs,ids=[s['id'] for s in specs])
def test_supplement_public_source_geometry_and_print(spec):
    item=library.form_by_id(spec['id']); t=fill.template(item['id']); fields=t['fields']; assert fields
    assert item['short_title'] and item['checked_at']=='2026-12-11'
    src=library.LIBRARY/'sources'/item['source_file']
    assert hashlib.sha256(src.read_bytes()).hexdigest()==item['original_sha256']
    with pdf.open(src) as source,pdf.open(library.LIBRARY/'files'/(item['id']+'.pdf')) as blank:
        assert len(blank)==item['pages']==len(item['source_pages'])
        for i,n in enumerate(item['source_pages']):
            page=source[n-1]
            if spec.get('rotation'):page.set_rotation((page.rotation+spec['rotation'])%360)
            crop=spec.get('page_regions',[None]*len(blank))[i]
            if crop:
                clip=pdf.Rect(*crop)*(page.rect.width/780)
                assert page.get_pixmap(matrix=pdf.Matrix(.4,.4),clip=clip+ (3,3,-3,-3)).samples==blank[i].get_pixmap(matrix=pdf.Matrix(.4,.4),clip=clip+ (3,3,-3,-3)).samples
                rest=pdf.Rect(2,clip.y1+2,page.rect.width-2,page.rect.height-2)
                assert min(blank[i].get_pixmap(matrix=pdf.Matrix(.4,.4),clip=rest).samples)==255
            else:assert page.get_pixmap(matrix=pdf.Matrix(.4,.4)).samples==blank[i].get_pixmap(matrix=pdf.Matrix(.4,.4)).samples
    bool_values={}; all_values={}; gates=[]
    for f in fields:
        fill.OverlayField(**f)
        if fill.is_protected(f):
            gates.append(f)
            with pytest.raises(HTTPException):fill.validate_values(fields,{f['id']:'X'})
        elif f['kind']=='underline':
            g=f['id'].rsplit('_',1)[0];bool_values.setdefault(g,f['id'])
        elif visit_form_fill.sex_option(f):bool_values.setdefault('patient.sex',f['id'])
        elif f['kind']=='checkbox':all_values[f['id']]=True
        elif f['kind']=='date':all_values[f['id']]='2026-12-11'
        elif f['kind']=='number':all_values[f['id']]='1'
        else:all_values[f['id']]='Т'
    for fid in bool_values.values():all_values[fid]=True
    fill.validate_fields(fields,len(t['pages']));fill.validate_values(fields,all_values)
    for i,a in enumerate(fields):
        aa=a['box']
        for b in fields[i+1:]:
            if a['page']!=b['page']: continue
            bb=b['box']; assert not(min(aa['x']+aa['width'],bb['x']+bb['width'])-max(aa['x'],bb['x'])>0.00001 and min(aa['y']+aa['height'],bb['y']+bb['height'])-max(aa['y'],bb['y'])>0.00001),(a['label'],b['label'])
    draft={'template':t,'values':all_values,'reviewed':False}
    with pytest.raises(HTTPException,match='409'):fill.render(draft)
    with pdf.open(stream=fill.render({**draft,'reviewed':True}),filetype='pdf') as doc:
        assert len(doc)==item['pages'] and all(pg.rect.width>0 for pg in doc)
    if item['id'].startswith('free-'):
        assert gates and 'не утвержденный' in item['note']
        assert not any('patient.oms'==f['semantic_key'] or 'patient.snils'==f['semantic_key'] for f in fields)

def test_078_never_registered_as_university_form_and_guidance_exists():
    assert not any('078' in f['code'] and 'вуз' in f['title'].lower() for f in library.catalog())
    guide=json.loads((root.parent/'docs/visit-form-guide.json').read_text())
    assert any('0/78' in r['code'] and 'не установлены' in r['title'] for r in guide)
    assert all(r['source'].startswith('https://') for r in guide)
    assert len(guide) == 70
    ids = {form["id"] for form in library.catalog()}
    for entry in guide:
        for key in ("form_id", "related_form"):
            if entry.get(key):
                assert entry[key] in ids
