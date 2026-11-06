"""Prepared layouts, durable values, safe manual geometry and final PDFs."""
import copy
import hashlib
import pymupdf
import pytest
from fastapi.testclient import TestClient
from app.integrated import app
from app.workspace import form_filling as filling, form_library

@pytest.fixture
def client():
    with TestClient(app) as client:
        client.headers.update({'X-Requested-With':'priem'})
        assert client.post('/workspace/api/auth/login',json={'username':'doctor','password':'PriemDemo2026!'}).status_code==200
        yield client

def save(client,draft,fields=None,values=None,reviewed=False,version=None):
    return client.put('/workspace/api/form-drafts/'+draft['id'],json={
        'expected_version':version or draft['version'],
        'fields':draft['template']['fields'] if fields is None else fields,
        'values':draft['values'] if values is None else values,
        'layout_reviewed':reviewed or draft['template']['layout_reviewed'], 'reviewed':reviewed})

@pytest.mark.parametrize('form_id',[f['id'] for f in form_library.catalog()])
def test_catalog_has_hash_bound_fields_with_valid_geometry(form_id):
    template=filling.template(form_id)
    assert template['fields'] and len(template['fields'])<=3000
    filling.validate_fields(template['fields'],len(template['pages']))
    assert len({f['id'] for f in template['fields']})==len(template['fields'])
    assert template['pdf_sha256']==hashlib.sha256((form_library.LIBRARY/'files'/(form_id+'.pdf')).read_bytes()).hexdigest()

def test_edit_save_reload_finish_pdf_and_reopen(client):
    draft=client.post('/workspace/api/library/079-2025/drafts').json()
    name=next(f for f in draft['template']['fields'] if f.get('semantic_key')=='patient.full_name')
    values={name['id']:'Анна Тестовая'}
    response=save(client,draft,values=values)
    assert response.status_code==200,response.text
    saved=response.json()
    restored=client.get('/workspace/api/form-drafts/'+draft['id']).json()
    assert restored['values']==values and restored['version']==saved['version']
    assert client.get('/workspace/api/form-drafts/'+draft['id']+'/pdf').status_code==409
    completed=save(client,restored,reviewed=True)
    assert completed.status_code==200,completed.text
    finished=completed.json()
    pdf=client.get('/workspace/api/form-drafts/'+draft['id']+'/pdf')
    assert pdf.status_code==200
    with pymupdf.open(stream=pdf.content,filetype='pdf') as document:
        assert len(document)==2 and 'Анна Тестовая' in document[0].get_text().replace('\xa0',' ')
        assert 'ЧЕРНОВИК' not in document[0].get_text()
    edited=save(client,finished,values={name['id']:'Другое значение'})
    assert edited.status_code==200 and not edited.json()['reviewed']
    assert save(client,finished,values=values,version=saved['version']).status_code==409

def test_signature_regions_cannot_be_removed_to_place_a_manual_value(client):
    draft=client.post('/workspace/api/library/079-2025/drafts').json()
    protected=next(f for f in draft['template']['fields'] if f['kind']=='protected')
    manual={**protected,'id':'f_manual','label':'Дополнительное поле','kind':'text'}
    fields=[f for f in draft['template']['fields'] if f['kind']!='protected']+[manual]
    assert save(client,draft,fields=fields,values={'f_manual':'Тест'}).status_code==422
    forged=[{**f,'kind':'text','label':'Реквизиты'} if f['id']==protected['id'] else f for f in draft['template']['fields']]
    assert save(client,draft,fields=forged,values={protected['id']:'Тест'}).status_code==422

def test_manual_field_moves_and_resizes_without_losing_value(client):
    draft=client.post('/workspace/api/library/079-2025/drafts').json()
    manual={'id':'f_movable','label':'Дополнительное поле','semantic_key':'','page':0,'box':{'x':.1,'y':.08,'width':.3,'height':.035},'kind':'text','font_size':9,'max_length':1000,'required':False}
    response=save(client,draft,fields=draft['template']['fields']+[manual],values={'f_movable':'Тест'})
    assert response.status_code==200,response.text
    saved=response.json();moved=copy.deepcopy(saved['template']['fields'])
    next(f for f in moved if f['id']=='f_movable')['box'].update(x=.15,y=.10,width=.4)
    response=save(client,saved,fields=moved)
    assert response.status_code==200,response.text
    restored=client.get('/workspace/api/form-drafts/'+draft['id']).json()
    field=next(f for f in restored['template']['fields'] if f['id']=='f_movable')
    assert field['box']['x']==.15 and field['box']['width']==.4
    assert restored['values']['f_movable']=='Тест'
    field['box']['x']=.9
    assert save(client,restored,fields=restored['template']['fields']).status_code==422

def test_unknown_values_and_required_fields_cannot_silently_complete(client):
    draft=client.post('/workspace/api/library/079-2025/drafts').json()
    name=next(f for f in draft['template']['fields'] if f.get('semantic_key')=='patient.full_name')
    assert save(client,draft,values={'unknown':'Тест'},reviewed=True).status_code==422
    fields=copy.deepcopy(draft['template']['fields'])
    next(f for f in fields if f['id']==name['id'])['required']=True
    assert save(client,draft,fields=fields,values={},reviewed=True).status_code==422
