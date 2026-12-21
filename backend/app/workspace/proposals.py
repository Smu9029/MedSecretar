"""Deterministic document proposals; editable snapshots require a doctor's decision."""
import hashlib
import json
from datetime import datetime
from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field
from .exports import TITLES
from .scenarios import FIELDS
from .visit_form_fill import pending_clinical

class Contents(BaseModel):
    patient_name:str=Field(min_length=1,max_length=150)
    birth_date:str=Field(default='',max_length=10)
    date:str=Field(min_length=10,max_length=10)
    doctor_name:str=Field(min_length=1,max_length=200)
    clinic_name:str=Field(min_length=1,max_length=200)
    fields:dict[str,str]=Field(default_factory=dict)
    study:str=Field(default='',max_length=2000)
    reason:str=Field(default='',max_length=4000)
    statement:str=Field(default='',max_length=4000)
    notes:str=Field(default='',max_length=10000)
    reviewed:bool=False
class Accept(Contents):expected_input_version:int

def validate(body):
    for value in [body.patient_name,body.doctor_name,body.clinic_name]:
        if not value.strip():raise HTTPException(422,'Заполните пациента, врача и клинику')
    try:
        datetime.strptime(body.date,'%Y-%m-%d')
        if body.birth_date:datetime.strptime(body.birth_date,'%Y-%m-%d')
    except ValueError:raise HTTPException(422,'Проверьте даты')
    if set(body.fields)-set(FIELDS) or any(len(v)>10000 for v in body.fields.values()):raise HTTPException(422,'Проверьте поля документа')

def install(app,db,require_user,get_encounter,get_patient,get_document,audit,uid,now):
    with db() as c:c.execute('CREATE TABLE IF NOT EXISTS proposal_decisions(id TEXT PRIMARY KEY,encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE,status TEXT NOT NULL,document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,updated TEXT NOT NULL)')
    def candidates(c,id):
        e=get_encounter(c,id);p=get_patient(c,e['patient_id']);profile=json.loads(c.execute("SELECT value FROM settings WHERE key='profile'").fetchone()['value'])
        evidence=' '.join(segment['text'] for segment in e['transcript'])
        types=[{'type':'protocol','reason':'Для сохранения сведений текущего приёма'}]
        if any(word in evidence.lower() for word in ['справк','посещен','attendance','confirmation']):types.insert(0,{'type':'attendance','reason':'В разговоре есть просьба подтвердить посещение'})
        if any(word in evidence.lower() for word in ['направлен','referral']):types.insert(0,{'type':'referral','reason':'В разговоре упоминается направление; исследование указывает врач'})
        if not any(t['type']=='attendance' for t in types):types.append({'type':'attendance','reason':'Можно подтвердить факт текущего посещения'})
        if not any(t['type']=='referral' for t in types):
            types.append({'type':'referral','reason':'Выберите, если врач назначил исследование'})
        review=pending_clinical(e)
        rows=[]
        for item in types:
            pid=hashlib.sha256(f'{id}:{e["input_version"]}:{item["type"]}'.encode()).hexdigest()[:32]
            d=c.execute('SELECT * FROM proposal_decisions WHERE id=?',(pid,)).fetchone()
            values={k:(v.get('value','') if v.get('status')=='confirmed' else '') for k,v in e['card'].items()}
            row={'id':pid,**item,'title':TITLES[item['type']],'status':d['status'] if d and (d['status']!='accepted' or d['document_id']) else 'available','document_id':d['document_id'] if d else None,'input_version':e['input_version'],'stale':e['analysis_stale'] if 'analysis_stale' in e else bool(e['analysis'] and e['analysis']['input_version']!=e['input_version']),'mode':'rules','pending_review':{k:v for k,v in review.items() if k in FIELDS} if item['type']=='protocol' else {},'contents':{'patient_name':p['name'],'birth_date':p.get('birth_date') or '', 'date':e['date'][:10],'doctor_name':profile['doctor_name'],'clinic_name':profile['clinic_name'],'fields':values,'study':'','reason':values.get('complaints',''),'statement':'Пациент посетил приём в указанную дату.','notes':e['notes']},'missing':[k for k in FIELDS if not values.get(k)],'sources':{k:v.get('source') for k,v in e['card'].items()}}
            rows.append(row)
        return e,p,profile,rows
    @app.get('/api/encounters/{id}/proposals')
    def proposals(id:str,user=Depends(require_user)):
        with db() as c:return candidates(c,id)[3]
    @app.post('/api/encounters/{id}/proposals/{pid}/reject')
    def reject(id:str,pid:str,user=Depends(require_user)):
        with db() as c:
            proposal=next((p for p in candidates(c,id)[3] if p['id']==pid),None)
            if not proposal:raise HTTPException(404,'Предложение не найдено')
            if proposal['status']=='accepted':raise HTTPException(409,'Документ уже создан')
            c.execute('INSERT OR REPLACE INTO proposal_decisions VALUES(?,?,?,?,?)',(pid,id,'rejected',None,now()));audit(c,'proposal_rejected',pid)
        return {'ok':True}
    @app.post('/api/encounters/{id}/proposals/{pid}/restore')
    def restore(id:str,pid:str,user=Depends(require_user)):
        with db() as c:
            get_encounter(c,id);c.execute("DELETE FROM proposal_decisions WHERE id=? AND encounter_id=? AND status='rejected'",(pid,id));audit(c,'proposal_restored',pid)
        return {'ok':True}
    def snapshot(contents,e,p,profile,type,docid,version):
        return {'patient':{**p,'name':contents.patient_name,'birth_date':contents.birth_date},'profile':{**profile,'doctor_name':contents.doctor_name,'clinic_name':contents.clinic_name},'fields':{k:{'value':contents.fields.get(k,''),'status':'confirmed' if contents.fields.get(k,'').strip() else 'missing','source':e['card'].get(k,{}).get('source')} for k in FIELDS},'date':contents.date,'type':type,'language':'ru','study':contents.study,'reason':contents.reason,'statement':contents.statement,'notes':contents.notes,'version_label':f'v{version} · {docid[:8]}','input_version':e['input_version'],'origin':'proposal','doctor_edited':True}
    @app.post('/api/encounters/{id}/proposals/{pid}/accept')
    def accept(id:str,pid:str,body:Accept,user=Depends(require_user)):
        validate(body)
        with db() as c:
            e,p,profile,rows=candidates(c,id);proposal=next((p for p in rows if p['id']==pid),None)
            if not proposal or body.expected_input_version!=e['input_version']:raise HTTPException(409,'Приём изменился. Обновите предложения и проверьте сведения заново.')
            if proposal['status']!='available':raise HTTPException(409,'По этому предложению уже принято решение')
            if proposal['stale']:raise HTTPException(409,'Карточка основана на прежнем тексте. Обновите разбор или сведения приёма.')
            if proposal['type']=='referral' and body.reviewed and (not body.study.strip() or not body.reason.strip()):raise HTTPException(422,'Укажите исследование и основание направления')
            if proposal['type']=='attendance' and body.reviewed and not body.statement.strip():raise HTTPException(422,'Заполните содержание справки')
            version=c.execute('SELECT COALESCE(MAX(version),0)+1 FROM documents WHERE encounter_id=? AND type=?',(id,proposal['type'])).fetchone()[0];docid=uid();s=snapshot(body,e,p,profile,proposal['type'],docid,version)
            c.execute('INSERT INTO documents VALUES(?,?,?,?,?,?,?,?)',(docid,id,proposal['type'],TITLES[proposal['type']],version,'reviewed' if body.reviewed else 'draft',json.dumps(s,ensure_ascii=False),now()))
            c.execute('INSERT OR REPLACE INTO proposal_decisions VALUES(?,?,?,?,?)',(pid,id,'accepted',docid,now()));audit(c,'proposal_accepted',pid)
            if body.reviewed:audit(c,'document_reviewed',docid)
        return {'id':docid,'status':'reviewed' if body.reviewed else 'draft'}
    @app.put('/api/documents/{id}/contents')
    def edit(id:str,body:Contents,user=Depends(require_user)):
        validate(body)
        with db() as c:
            d=get_document(c,id)
            if d['status']!='draft':raise HTTPException(409,'Проверенная версия неизменяема. Создайте новую версию.')
            if d['type']=='referral' and body.reviewed and (not body.study.strip() or not body.reason.strip()):raise HTTPException(422,'Укажите исследование и основание')
            if d['type']=='attendance' and body.reviewed and not body.statement.strip():raise HTTPException(422,'Заполните содержание справки')
            s=d['snapshot'];e=get_encounter(c,d['encounter_id']);s=snapshot(body,{**e,'input_version':s['input_version']},s['patient'],s['profile'],d['type'],id,d['version'])
            s['language']=d['snapshot'].get('language','ru')
            c.execute('UPDATE documents SET snapshot=?,status=? WHERE id=?',(json.dumps(s,ensure_ascii=False),'reviewed' if body.reviewed else 'draft',id));audit(c,'document_edited',id)
        return {'ok':True}
