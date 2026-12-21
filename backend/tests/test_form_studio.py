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


def visit_fixture(client, name='Петров Тест', text='Третий день болит горло.'):
    patient=client.post('/workspace/api/patients',json={'name':name,'birth_date':'2012-08-06'}).json()
    visit=client.post('/workspace/api/encounters',json={'patient_id':patient['id']}).json()
    path=f"/workspace/api/encounters/{visit['id']}"
    visit=client.put(path+'/transcript',json={'expected_version':visit['input_version'],
          'segments':[{'speaker':'Пациент','text':text}]}).json()
    return path,visit


def test_visit_form_prefill_is_scoped_and_cascades(client):
    path,visit=visit_fixture(client)
    other_path,other=visit_fixture(client,'Сидоров Тест')
    url='/workspace/api/library/079-2025/drafts'
    global_blank=client.post(url).json()
    query={'encounter_id':visit['id'],'expected_input_version':visit['input_version']}
    result=client.post(url,params=query)
    assert result.status_code==200,result.text
    draft=result.json()
    field=next(f for f in draft['template']['fields'] if f['semantic_key']=='patient.full_name')
    assert draft['values'][field['id']]=='Петров Тест'
    assert draft['provenance'][field['id']]['source']=='visit_record'
    assert draft['reviewed'] is False
    assert all(not filling.is_protected(f) for f in draft['template']['fields'] if f['id'] in draft['values'])
    assert draft['id'] not in [d['id'] for d in client.get(url).json()]
    assert global_blank['id'] not in [d['id'] for d in client.get(url,params=query).json()]
    assert client.get(other_path+'/form-drafts').json()==[]
    assert client.get(path+'/form-drafts').json()[0]['id']==draft['id']
    assert client.delete(path).status_code in (200,204)
    assert client.get('/workspace/api/form-drafts/'+draft['id']).status_code==404


def test_visit_form_holds_transcript_candidates_and_rejects_stale_acceptance(client):
    path,visit=visit_fixture(client)
    url='/workspace/api/library/072-2025/drafts'
    params={'encounter_id':visit['id'],'expected_input_version':visit['input_version']}
    draft=client.post(url,params=params).json()
    assert 'proposals' in draft,draft
    key='auto_p1_181_126'
    assert key not in draft['values']
    assert draft['proposals'][key]['value']=='боль в горле'
    assert draft['proposals'][key]['evidence']==['болит горло']
    route='/workspace/api/form-drafts/'+draft['id']
    assert client.get(route+'/pdf').status_code==409
    assert save(client,draft,reviewed=True).status_code==422
    accepted=client.post(route+'/accept',json={'expected_version':draft['version'],'field_ids':[key]}).json()
    assert accepted['values'][key]=='боль в горле'
    assert key not in accepted['proposals']
    stale=client.post(url,params=params).json()
    assert client.put(path+'/transcript',json={'expected_version':visit['input_version'],'segments':[]}).status_code==200
    assert client.post(url,params=params).status_code==409
    stale_url='/workspace/api/form-drafts/'+stale['id']
    assert client.post(stale_url+'/accept',json={'expected_version':stale['version'],'field_ids':[key]}).status_code==409
    rejected=client.post(stale_url+'/reject',json={'expected_version':stale['version'],'field_ids':[key]}).json()
    assert key not in rejected['proposals'] and key not in rejected['values']


def test_protocol_candidates_do_not_prefill_unverified_facts(client):
    path,visit=visit_fixture(client,text='Болит горло. Кашля нет.')
    rows=client.get(path+'/proposals').json()
    protocol=next(r for r in rows if r['type']=='protocol')
    assert protocol['contents']['fields']['complaints']==''
    assert protocol['pending_review']['complaints']=={'value':'боль в горле','evidence':['Болит горло']}
    assert {r['type'] for r in rows}=={'protocol','attendance','referral'}


def test_inline_protocol_shows_unverified_facts_without_review_or_export(client):
    path,visit=visit_fixture(client,text='Третий день болит горло. Кашля нет.')
    body={'type':'protocol','language':'ru','from_conversation':True,'expected_input_version':visit['input_version']}
    response=client.post(path+'/documents',json=body)
    assert response.status_code==200,response.text
    doc_url='/workspace/api/documents/'+response.json()['id']
    d=client.get(doc_url).json()
    assert d['status']=='draft'
    f=d['snapshot']['fields']['complaints']
    assert f['value']=='боль в горле' and f['status']=='proposed'
    assert f['evidence']==['болит горло']
    assert client.post(doc_url+'/review').status_code==422
    assert client.get(doc_url+'/export/pdf').status_code==409
    assert client.post(path+'/documents',json={**body,'expected_input_version':1}).status_code==409


def test_inline_pdf_manual_field_can_replace_but_not_silently_apply_suggestion(client):
    path,visit=visit_fixture(client)
    opts={'encounter_id':visit['id'],'expected_input_version':visit['input_version']}
    draft=client.post('/workspace/api/library/072-2025/drafts',params=opts).json()
    field='auto_p1_181_126'
    endpoint='/workspace/api/form-drafts/'+draft['id']
    base={'expected_version':draft['version'],'fields':draft['template']['fields'],
          'layout_reviewed':False,'reviewed':False,'replaced_suggestions':[field]}
    assert client.put(endpoint,json={**base,'values':draft['values']}).status_code==422
    edited=client.put(endpoint,json={**base,'values':{**draft['values'],field:'Боль при глотании'}})
    assert edited.status_code==200,edited.text
    d=edited.json()
    assert d['values'][field]=='Боль при глотании' and field not in d['proposals']
    assert d['provenance'][field]['source']=='human' and not d['reviewed']


@pytest.mark.parametrize("legacy_binding", [False, True])
def test_reassigning_visit_never_opens_previous_patients_form(client, legacy_binding):
    path, first_visit = visit_fixture(client, name="Тестова Вера")
    other = client.post('/workspace/api/patients', json={'name':'Другова Ирина'}).json()
    url = '/workspace/api/library/079-2025/drafts'
    query = {'encounter_id': first_visit['id'], 'expected_input_version': first_visit['input_version']}
    old = client.post(url, params=query).json()
    assert old['values']['auto_p0_703_603'] == 'Тестова Вера'
    if legacy_binding:
        from app.workspace.main import db
        with db() as dbx:
            dbx.execute("UPDATE form_drafts SET payload=json_remove(payload,'$.patient_id') WHERE id=?", (old['id'],))
    reassigned = client.put(path+'/patient', json={'patient_id':other['id']})
    assert reassigned.status_code == 200, reassigned.text
    assert client.get(path+'/form-drafts').json() == []
    assert client.get(url, params=query).json() == []
    previous = '/workspace/api/form-drafts/'+old['id']
    assert client.get(previous).status_code == 404
    assert client.get(previous+'/pdf').status_code == 404
    fresh = client.post(url, params=query).json()
    assert fresh['values']['auto_p0_703_603'] == 'Другова Ирина'
    assert client.put(path+'/patient',json={'patient_id':first_visit['patient_id']}).status_code == 200
    assert client.get(previous).json()['values']['auto_p0_703_603'] == 'Тестова Вера'
    assert client.get('/workspace/api/form-drafts/'+fresh['id']).status_code == 404


def test_editing_card_invalidates_old_suggestion_without_transcript_change(client):
    path, visit = visit_fixture(client)
    first = client.put(path+'/card',json={'card':{'complaints':{'status':'manual','value':'Сухость в горле'}}})
    assert first.status_code == 200
    url = '/workspace/api/library/072-2025/drafts'
    query = {'encounter_id':visit['id'],'expected_input_version':visit['input_version']}
    draft = client.post(url,params=query).json()
    key='auto_p1_181_126'
    assert draft['proposals'][key]['value']=='Сухость в горле'
    updated = client.put(path+'/card',json={'card':{'complaints':{'status':'confirmed','value':'Осиплость голоса'}}})
    assert updated.json()['input_version']==visit['input_version']
    doc = '/workspace/api/form-drafts/'+draft['id']
    args={'field_ids':[key],'expected_version':draft['version']}
    assert client.post(doc+'/accept',json=args).status_code==409
    assert client.post(doc+'/reject',json=args).status_code==200
    new = client.post(url,params=query).json()
    assert new['values'][key]=='Осиплость голоса'
    assert key not in new['proposals']


def test_full_072_visit_autofill_and_refresh_without_overwriting_doctor(client):
    api = '/workspace/api'
    def post(path, body=None):
        result = client.post(api+path,json=body)
        assert result.is_success, result.text
        return result.json()

    name = "Мария Тестовая Сергеева"
    profile = client.get(api+"/profile").json()
    new_profile = {**profile, "clinic_name":"Учебная клиника", "clinic_address":"ул. Макетная, 5",
                   "clinic_ogrn":"0000000000000"}
    assert client.put(api+"/profile",json=new_profile).is_success
    try:
        # Seed sparse draft first; simulate enriching a card after the form was already opened.
        patient = post("/patients", {"name":name, "birth_date":"1988-09-11"})
        e = post("/encounters",{"patient_id":patient["id"]})
        path = f"/encounters/{e['id']}"
        transcript = {"expected_version":e["input_version"],"segments":[{"speaker":"Пациент","text":
                      "Третий день болит горло. В моём анализе отмечен результат 7."}]}
        e = client.put(api+path+"/transcript",json=transcript).json()
        d = post(f"/library/072-2025/drafts?encounter_id={e['id']}&expected_input_version={e['input_version']}")
        dpath = "/form-drafts/"+d["id"]
        assert d["proposals"]["auto_p1_181_126"]["value"] == "боль в горле"
        assert d["proposals"]["cur_p1_169_190"]["value"] == "В моём анализе отмечен результат 7"
        d = post(dpath+"/reject",{"expected_version":d["version"],"field_ids":["cur_p1_169_190"]})
        response = save(client,d,values={**d["values"],"auto_p0_548_654":"Проверенное имя врача (тест)"})
        assert response.is_success, response.text
        assert "auto_p0_503_744" not in d["values"]
        addr = {"region":"Тестовая область","district":"Учебный","city":"Макетск","street":"Архивная",
                "house":"18","building":"2","apartment":"34","phone":"+7 000 000-01-02"}
        stay = {"region":"Другая область","city":"Примерск","street":"Временная","house":"7"}
        data = {"name":name,"birth_date":"1988-09-11","note":"Не переносить",
                "document_details":{"residence":addr,"stay":stay,"oms":"0000 0000 0000 0000",
                                    "insurer":"ОМС Учебная","snils":"00000000000","sex":"female"}}
        assert client.put(api+"/patients/"+patient["id"],json=data).is_success
        # The old abbreviated edit path must preserve the structured details.
        answer = client.put(api+"/patients/"+patient["id"],json={"name":name,"birth_date":"1988-09-11"})
        assert answer.json()["document_details"]["residence"] == addr
        new = post(dpath+"/refresh-visit")
        values = new["values"]
        expected = {
            "auto_p0_131_418":"Учебная клиника, ул. Макетная, 5", "auto_p0_131_442":"0000000000000",
            "auto_p0_548_654":"Проверенное имя врача (тест)", "cur_p0_195_483":"11", "cur_p0_305_483":"1988",
            "auto_p0_701_701":"Тестовая область", "cur_p0_130_516":"Учебный",
            "auto_p0_819_724":"Макетск", "cur_p0_122_532":"Архивная", "auto_p0_503_744":"18",
            "auto_p0_693_745":"2", "auto_p0_818_746":"34", "auto_p0_919_747":"+7 000 000-01-02",
            "auto_p0_707_770":"Другая область", "auto_p0_869_793":"Примерск", "cur_p0_121_581":"Временная",
            "auto_p0_503_814":"7", "auto_p0_555_838":"0000000000000000", "cur_p0_229_649":"ОМС Учебная",
            "auto_p0_572_1093":"000-000-000 00", "choice_p0_sex_2":True,
        }
        ordinary = {k: v for k, v in expected.items() if k in {
            "auto_p0_131_418","auto_p0_131_442","auto_p0_548_654","cur_p0_195_483","cur_p0_305_483"}}
        assert values == {**values, **ordinary}
        administrative = {k: v for k, v in expected.items() if k not in ordinary}
        assert not administrative.keys() & values.keys()
        pending = {key: p["value"] for key,p in new["proposals"].items() if p["model_id"] == "patient_record_review"}
        assert administrative == pending
        assert set(new["proposals"]) == {"auto_p1_181_126", *administrative}
        assert "auto_p0_880_1296" not in values
        assert "auto_p0_919_817" not in values
        assert post(dpath+"/refresh-visit")["version"] == new["version"]
        pdf_url=api+dpath+"/pdf?preview=true"
        with pymupdf.open(stream=client.get(pdf_url).content,filetype="pdf") as before:
            assert not before[0].search_for(administrative["auto_p0_572_1093"])
        checked=post(dpath+"/accept",{"expected_version":new["version"],"field_ids":list(administrative)})
        assert checked["values"] == {**values, **administrative}
        assert checked["provenance"]["auto_p0_572_1093"]["source"] == "patient_record_reviewed"
        assert "value" not in checked["provenance"]["auto_p0_572_1093"]
        with pymupdf.open(stream=client.get(pdf_url).content,filetype="pdf") as after:
            assert after[0].search_for(administrative["auto_p0_572_1093"])
        listed=next(p for p in client.get(api+"/patients").json() if p["id"]==patient["id"])
        assert "document_details" not in listed and "details_json" not in listed
        assert client.get(api+"/patients/"+patient["id"]+"/document-details").json()["residence"] == addr
        assert client.get(api+dpath).json()["values"] == checked["values"]
        data["document_details"]["residence"]["house"]="42"
        assert client.put(api+"/patients/"+patient["id"],json=data).is_success
        resynced=post(dpath+"/refresh-visit")
        assert "auto_p0_503_744" not in resynced["values"]
        assert resynced["proposals"]["auto_p0_503_744"]["value"]=="42"
        assert resynced["values"]["auto_p0_548_654"]=="Проверенное имя врача (тест)"
        assert resynced["values"]["auto_p0_572_1093"]=="000-000-000 00"
    finally:
        assert client.put(api+"/profile",json=profile).is_success
