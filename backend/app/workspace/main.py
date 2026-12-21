import hashlib
import hmac
import io
import json
import os
import secrets
import sqlite3
import time
import zipfile
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
from fastapi import FastAPI, Depends, HTTPException, Request, Response, UploadFile, File
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from . import account
from .patient_details import PatientDetails, attach_details, save_details
from .scenarios import SCENARIOS, FIELDS
from .exports import render_docx, render_pdf, TITLES

ROOT=Path(__file__).resolve().parents[3]
DATA=Path(os.environ.get('PRIEM_DATA_DIR',ROOT/'data')).resolve()
DATA.mkdir(parents=True,exist_ok=True)
FILES=DATA/'files';FILES.mkdir(exist_ok=True)
DB=DATA/'priem.sqlite3'
LOCK=threading.RLock()
os.chmod(DATA,0o700)
os.chmod(FILES,0o700)
app=FastAPI(title='Приём API',version='1.0.0',docs_url='/api/docs',openapi_url='/api/openapi.json',redoc_url=None)

def now():return datetime.now(timezone.utc).isoformat()
def uid():return uuid4().hex
def dump(x):return json.dumps(x,ensure_ascii=False)
@contextmanager
def db():
    with LOCK:
        con=sqlite3.connect(DB,timeout=10);con.row_factory=sqlite3.Row;con.execute('PRAGMA foreign_keys=ON')
        try:yield con;con.commit()
        except Exception:con.rollback();raise
        finally:con.close()
def audit(c,action,entity):c.execute('INSERT INTO audit VALUES(?,?,?,?)',(uid(),now(),action,entity))
def encode_password(password,salt):return hashlib.scrypt(password.encode(),salt=bytes.fromhex(salt),n=16384,r=8,p=1).hex()
def init():
    with db() as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.executescript('''
        CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id), expires REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS patients(id TEXT PRIMARY KEY, name TEXT NOT NULL, birth_date TEXT, note TEXT NOT NULL, demo INTEGER NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS encounters(id TEXT PRIMARY KEY,patient_id TEXT REFERENCES patients(id) ON DELETE CASCADE,title TEXT NOT NULL,date TEXT NOT NULL,status TEXT NOT NULL,scenario_id TEXT,transcript TEXT NOT NULL,input_version INTEGER NOT NULL,card TEXT NOT NULL,analysis TEXT,notes TEXT NOT NULL,created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY,encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE,name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,source TEXT NOT NULL,created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE,input_version INTEGER NOT NULL,scenario_id TEXT,status TEXT NOT NULL,created_at REAL NOT NULL,result TEXT,error TEXT);
        CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE,type TEXT NOT NULL,title TEXT NOT NULL,version INTEGER NOT NULL,status TEXT NOT NULL,snapshot TEXT NOT NULL,created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,date TEXT NOT NULL,action TEXT NOT NULL,entity TEXT NOT NULL);
        ''')
        if not c.execute('SELECT 1 FROM users').fetchone():
            salt=secrets.token_hex(16);password=os.environ.get('PRIEM_PASSWORD','PriemDemo2026!')
            c.execute('INSERT INTO users VALUES(?,?,?,?)',(uid(),'doctor',salt,encode_password(password,salt)))
        c.execute("CREATE TABLE IF NOT EXISTS patient_flags(patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE, archived INTEGER NOT NULL DEFAULT 0, tracked INTEGER NOT NULL DEFAULT 0)")
        c.execute('CREATE TABLE IF NOT EXISTS encounter_patient_drafts(patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE)')
        c.execute("CREATE TABLE IF NOT EXISTS patient_document_details(patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE, payload TEXT NOT NULL)")
        account.migrate(c)
        # Normalize only the unchanged note supplied with older example records.
        c.execute("UPDATE patients SET note=? WHERE demo=1 AND note=?", ('Вымышленный пациент', 'Вымышленный пациент · демо'))
        c.execute('INSERT OR IGNORE INTO settings VALUES(?,?)',('profile',dump({'doctor_name':'Врач · учебный профиль','clinic_name':'Учебная клиника'})))
        profile = json.loads(c.execute("SELECT value FROM settings WHERE key='profile'").fetchone()[0])
        if profile.get('clinic_name') == 'Демонстрационная клиника':
            profile['clinic_name'] = 'Учебная клиника'
            c.execute("UPDATE settings SET value=? WHERE key='profile'", (dump(profile),))
        c.execute("UPDATE jobs SET status='failed',error='Обработка прервана перезапуском сервера' WHERE status IN ('queued','running')")
init()
os.chmod(DB,0o600)

def require_user(request:Request):
    token=request.cookies.get('priem_session','')
    with db() as c:
        row=c.execute('SELECT s.user_id,s.last_seen,a.idle_minutes FROM sessions s JOIN account_security a ON a.user_id=s.user_id WHERE s.token=? AND s.expires>?',(hashlib.sha256(token.encode()).hexdigest(),time.time())).fetchone()
        if row and row['last_seen']<time.time()-row['idle_minutes']*60:
            c.execute('DELETE FROM sessions WHERE token=?',(hashlib.sha256(token.encode()).hexdigest(),));row=None
        if row:c.execute('UPDATE sessions SET last_seen=? WHERE token=?',(time.time(),hashlib.sha256(token.encode()).hexdigest()))
    if not row:raise HTTPException(401,'Войдите в приложение')
    return row['user_id']

@app.middleware('http')
async def security(request,call_next):
    if request.url.path.startswith(('/api/','/workspace/api/')) and request.method not in ('GET','HEAD','OPTIONS'):
        if request.headers.get('x-requested-with')!='priem':return Response('CSRF check failed',status_code=403)
        origin=request.headers.get('origin')
        if origin:
            from urllib.parse import urlparse
            if urlparse(origin).netloc!=request.headers.get('host'):return Response('Origin check failed',status_code=403)
    response=await call_next(request)
    response.headers['X-Content-Type-Options']='nosniff'
    response.headers['Referrer-Policy']='same-origin'
    response.headers['X-Frame-Options']='SAMEORIGIN'
    if request.url.path.startswith(('/api/','/workspace/api/')):
        response.headers['Cache-Control']='no-store'
    return response

class Login(BaseModel):username:str=Field(max_length=100);password:str=Field(max_length=200);code:str=Field(default='',max_length=100)
FAILED={}
@app.post('/api/auth/login')
def login(body:Login,request:Request,response:Response):
    address=request.client.host if request.client else 'local';attempts=[t for t in FAILED.get(address,[]) if t>time.time()-300]
    if len(attempts)>=10:raise HTTPException(429,'Слишком много попыток. Подождите 5 минут.')
    with db() as c:
        row=c.execute('SELECT * FROM users WHERE username=?',(body.username,)).fetchone()
        if not row or not hmac.compare_digest(row['hash'],encode_password(body.password,row['salt'])):
            FAILED[address]=attempts+[time.time()];raise HTTPException(401,'Неверный логин или пароль')
        if not account.factor(c,row['id'],body.code):
            FAILED[address]=attempts+[time.time()];raise HTTPException(401,'Укажите действующий код приложения-аутентификатора или резервный код')
        token=secrets.token_urlsafe(32);c.execute('DELETE FROM sessions WHERE expires<?',(time.time(),))
        c.execute('INSERT INTO sessions(token,user_id,expires,created,last_seen,agent) VALUES(?,?,?,?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),row['id'],time.time()+12*3600,time.time(),time.time(),request.headers.get('user-agent','')[:300]))
        audit(c,'login',row['id'])
    FAILED.pop(address,None)
    response.set_cookie('priem_session',token,httponly=True,samesite='strict',secure=request.url.scheme=='https',max_age=12*3600)
    return {'username':body.username}
@app.get('/api/auth/me')
def me(user=Depends(require_user)):
    with db() as c:return {'username':c.execute('SELECT username FROM users WHERE id=?',(user,)).fetchone()['username']}
@app.post('/api/auth/logout')
def logout(request:Request,response:Response,user=Depends(require_user)):
    with db() as c:c.execute('DELETE FROM sessions WHERE token=?',(hashlib.sha256(request.cookies.get('priem_session','').encode()).hexdigest(),))
    response.delete_cookie('priem_session');return {'ok':True}
class PasswordChange(account.Credentials):new:str=Field(min_length=12,max_length=200)
@app.post('/api/auth/password')
def password_change(body:PasswordChange,request:Request,response:Response,user=Depends(require_user)):
    account.throttle(request,'password')
    if body.new==body.current or body.new.isspace():raise HTTPException(422,'Новый пароль должен отличаться от текущего и не состоять из пробелов')
    with db() as c:
        row=c.execute('SELECT * FROM users WHERE id=?',(user,)).fetchone()
        if not hmac.compare_digest(row['hash'],encode_password(body.current,row['salt'])):raise HTTPException(400,'Текущий пароль неверен')
        if not account.factor(c,user,body.code):raise HTTPException(400,'Неверный код второго этапа')
        salt=secrets.token_hex(16);c.execute('UPDATE users SET salt=?,hash=? WHERE id=?',(salt,encode_password(body.new,salt),user));c.execute('DELETE FROM sessions WHERE user_id=?',(user,));audit(c,'password_changed',user)
    response.delete_cookie('priem_session')
    return {'ok':True}

def get_patient(c,id):
    row=c.execute('SELECT p.*, pd.payload AS details_json, coalesce(f.archived,0) AS archived, coalesce(f.tracked,0) AS tracked FROM patients p LEFT JOIN patient_flags f ON f.patient_id=p.id LEFT JOIN patient_document_details pd ON pd.patient_id=p.id WHERE p.id=?',(id,)).fetchone()
    if not row:raise HTTPException(404,'Пациент не найден')
    patient = dict(row)
    patient['provisional'] = bool(c.execute('SELECT 1 FROM encounter_patient_drafts WHERE patient_id=?', (id,)).fetchone())
    return attach_details(patient)
def get_encounter(c,id):
    row=c.execute('SELECT * FROM encounters WHERE id=?',(id,)).fetchone()
    if not row:raise HTTPException(404,'Приём не найден')
    e=dict(row)
    for key in ['transcript','card','analysis']:e[key]=json.loads(e[key]) if e[key] else None
    e['card']={**empty_card(), **(e['card'] or {})}
    return e
def empty_card():return {k:{'value':'','status':'missing','source':None} for k in FIELDS}
def encounter_detail(c,id):
    e=get_encounter(c,id);e['patient']=get_patient(c,e['patient_id']);e['attachments']=[dict(r) for r in c.execute('SELECT * FROM attachments WHERE encounter_id=? ORDER BY created DESC',(id,))]
    e['documents']=[{k:r[k] for k in ['id','encounter_id','type','title','version','status','created']} for r in c.execute('SELECT * FROM documents WHERE encounter_id=? ORDER BY created DESC',(id,))]
    e['analysis_stale']=bool(e['analysis'] and e['analysis']['input_version']!=e['input_version']);return e
class PatientBody(BaseModel):
    name: str = Field(min_length=1,max_length=150)
    birth_date: str = Field(default='',max_length=10)
    note: str = Field(default='',max_length=2000)
    document_details: PatientDetails | None = None
def validate_patient(body):
    if not body.name.strip():raise HTTPException(422,'Укажите имя пациента')
    if body.birth_date:
        try:datetime.strptime(body.birth_date,'%Y-%m-%d')
        except ValueError:raise HTTPException(422,'Некорректная дата рождения')
@app.get('/api/patients')
def patients(user=Depends(require_user)):
    # Do not put identifiers or addresses into the general search/list response.
    with db() as c:return [dict(r) for r in c.execute('SELECT p.*, coalesce(f.archived,0) AS archived, coalesce(f.tracked,0) AS tracked, (SELECT count(*) FROM encounters e WHERE e.patient_id=p.id) as encounters_count FROM patients p LEFT JOIN patient_flags f ON f.patient_id=p.id WHERE NOT EXISTS (SELECT 1 FROM encounter_patient_drafts d WHERE d.patient_id=p.id) ORDER BY p.created DESC')]
@app.get('/api/patients/{id}/document-details')
def patient_doc_details(id:str,user=Depends(require_user)):
    with db() as c:return get_patient(c,id)['document_details']
@app.post('/api/patients')
def create_patient(body:PatientBody,user=Depends(require_user)):
    validate_patient(body);id=uid()
    with db() as c:c.execute('INSERT INTO patients VALUES(?,?,?,?,?,?)',(id,body.name.strip(),body.birth_date,body.note,0,now()));save_details(c,id,body.document_details);audit(c,'patient_created',id);return get_patient(c,id)
@app.put('/api/patients/{id}')
def update_patient(id:str,body:PatientBody,user=Depends(require_user)):
    validate_patient(body)
    with db() as c:get_patient(c,id);c.execute('UPDATE patients SET name=?,birth_date=?,note=? WHERE id=?',(body.name.strip(),body.birth_date,body.note,id));c.execute('DELETE FROM encounter_patient_drafts WHERE patient_id=?',(id,));save_details(c,id,body.document_details);audit(c,'patient_updated',id);return get_patient(c,id)
class PatientFlags(BaseModel):
    archived: bool | None = None
    tracked: bool | None = None
@app.patch('/api/patients/{id}/flags')
def update_patient_flags(id:str,body:PatientFlags,user=Depends(require_user)):
    with db() as c:
        patient=get_patient(c,id)
        archived=patient['archived'] if body.archived is None else int(body.archived)
        tracked=patient['tracked'] if body.tracked is None else int(body.tracked)
        c.execute('INSERT INTO patient_flags(patient_id,archived,tracked) VALUES(?,?,?) ON CONFLICT(patient_id) DO UPDATE SET archived=excluded.archived,tracked=excluded.tracked',(id,archived,tracked))
        audit(c,'patient_flags_updated',id)
        return get_patient(c,id)
@app.delete('/api/patients/{id}')
def delete_patient(id:str,user=Depends(require_user)):
    with db() as c:
        get_patient(c,id);files=[r['id'] for r in c.execute('SELECT a.id FROM attachments a JOIN encounters e ON a.encounter_id=e.id WHERE e.patient_id=?',(id,))]
        c.execute('DELETE FROM patients WHERE id=?',(id,));audit(c,'patient_deleted',id)
    for file in files:(FILES/file).unlink(missing_ok=True)
    return {'ok':True}
@app.get('/api/encounters')
def encounters(user=Depends(require_user)):
    with db() as c:
        return [dict(r) for r in c.execute('SELECT e.id,e.patient_id,e.title,e.date,e.status,e.scenario_id,p.name as patient_name,p.demo,(SELECT count(*) FROM documents d WHERE d.encounter_id=e.id) as documents_count FROM encounters e JOIN patients p ON p.id=e.patient_id ORDER BY e.created DESC')]
class EncounterBody(BaseModel):
    new_patient: bool = False
    patient_id: str | None = None
    patient: PatientBody | None = None
    title: str = Field(default='Очный приём', min_length=1, max_length=200)
@app.post('/api/encounters')
def create_encounter(body:EncounterBody,user=Depends(require_user)):
    if body.new_patient:
        if body.patient_id or body.patient is not None:
            raise HTTPException(422, 'Выберите новый приём или существующего пациента')
        body.patient = PatientBody(name='Новый пациент')
    title = 'Новый приём' if body.new_patient and 'title' not in body.model_fields_set else body.title
    if not title.strip():
        raise HTTPException(422, 'Укажите название приёма')
    if body.patient is not None:
        validate_patient(body.patient)
    if not body.patient_id and body.patient is None:
        raise HTTPException(422, 'Укажите пациента')
    id=uid()
    with db() as c:
        patient_id = body.patient_id
        if patient_id:
            get_patient(c,patient_id)
            if body.patient is not None:
                p = body.patient
                c.execute('UPDATE patients SET name=?,birth_date=?,note=? WHERE id=?', (p.name.strip(),p.birth_date,p.note,patient_id))
                c.execute('DELETE FROM encounter_patient_drafts WHERE patient_id=?', (patient_id,))
                save_details(c,patient_id,p.document_details)
                audit(c,'patient_updated',patient_id)
        else:
            p = body.patient
            patient_id = uid()
            c.execute('INSERT INTO patients VALUES(?,?,?,?,?,?)',(patient_id,p.name.strip(),p.birth_date,p.note,0,now()))
            save_details(c,patient_id,p.document_details)
            if body.new_patient:
                c.execute('INSERT INTO encounter_patient_drafts VALUES(?)', (patient_id,))
            audit(c,'patient_created',patient_id)
        c.execute('INSERT INTO encounters VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',(id,patient_id,title.strip(),now(),'draft',None,'[]',1,dump(empty_card()),None,'',now()))
        audit(c,'encounter_created',id)
        return encounter_detail(c,id)
class EncounterPatientBody(BaseModel):
    patient_id: str
@app.put('/api/encounters/{id}/patient')
def set_encounter_patient(id:str,body:EncounterPatientBody,user=Depends(require_user)):
    with db() as c:
        e = get_encounter(c,id)
        old = get_patient(c,e['patient_id'])
        target = get_patient(c,body.patient_id)
        if target['provisional']:
            raise HTTPException(422, 'Сначала заполните сведения пациента')
        if old['id']!=target['id']:
            # Preserve the original subject for old drafts before reassignment.
            c.execute('''UPDATE form_drafts SET payload=json_set(payload,'$.patient_id',?)
                         WHERE encounter_id=? AND json_extract(payload,'$.patient_id') IS NULL''',
                      (old['id'],id))
        c.execute('UPDATE encounters SET patient_id=? WHERE id=?', (body.patient_id,id))
        if old['provisional'] and not c.execute('SELECT 1 FROM encounters WHERE patient_id=?', (old['id'],)).fetchone():
            c.execute('DELETE FROM patients WHERE id=?', (old['id'],))
        audit(c,'encounter_patient_changed',id)
        return encounter_detail(c,id)
@app.get('/api/encounters/{id}')
def encounter(id:str,user=Depends(require_user)):
    with db() as c:return encounter_detail(c,id)

class EncounterTitle(BaseModel):
    title: str = Field(min_length=1, max_length=200)

@app.put('/api/encounters/{id}/title')
def rename_encounter(id: str, body: EncounterTitle, user=Depends(require_user)):
    title = body.title.strip()
    if not title:
        raise HTTPException(422, 'Укажите название приёма')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        previous = get_encounter(c, id)
        if title != previous['title']:
            c.execute('UPDATE encounters SET title=? WHERE id=?', (title, id))
            audit(c, 'encounter_renamed', id)
    return {'title': title}

class Segment(BaseModel):
    speaker: str = Field(max_length=100)
    text: str = Field(max_length=20000)
    time: str = Field(default="", max_length=20)
    segment_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{24}-[0-9]+$")
    start_ms: int | None = Field(default=None, ge=0)
    end_ms: int | None = Field(default=None, ge=0)


class TranscriptBody(BaseModel):segments:list[Segment]=Field(max_length=500);expected_version:int
@app.put('/api/encounters/{id}/transcript')
def transcript(id:str,body:TranscriptBody,user=Depends(require_user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        e=get_encounter(c,id)
        if body.expected_version!=e['input_version']:raise HTTPException(409,'Текст изменён в другом окне. Обновите приём.')
        c.execute('UPDATE encounters SET transcript=?,input_version=input_version+1 WHERE id=?',(dump([s.model_dump(exclude_none=True) for s in body.segments]),id));audit(c,'transcript_updated',id);return encounter_detail(c,id)
class CardBody(BaseModel):card:dict;notes:str=Field(default='',max_length=10000)
@app.put('/api/encounters/{id}/card')
def card(id:str,body:CardBody,user=Depends(require_user)):
    clean={}
    for key in FIELDS:
        v=body.card.get(key,{})
        if not isinstance(v,dict) or not isinstance(v.get('value',''),str) or len(v.get('value',''))>10000:raise HTTPException(422,'Некорректное поле карточки')
        status=v.get('status','manual')
        if status not in ['missing','mock','manual','confirmed','conflict']:raise HTTPException(422,'Некорректный статус поля')
        clean[key]={'value':v.get('value',''),'status':status,'source':v.get('source') if isinstance(v.get('source'),int) else None}
    with db() as c:get_encounter(c,id);c.execute('UPDATE encounters SET card=?,notes=? WHERE id=?',(dump(clean),body.notes,id));audit(c,'card_updated',id);return encounter_detail(c,id)
class StatusBody(BaseModel):status:str
@app.put('/api/encounters/{id}/status')
def encounter_status(id:str,body:StatusBody,user=Depends(require_user)):
    if body.status not in ['draft','completed']:raise HTTPException(422,'Некорректный статус')
    with db() as c:get_encounter(c,id);c.execute('UPDATE encounters SET status=? WHERE id=?',(body.status,id));audit(c,'encounter_status',id);return encounter_detail(c,id)
@app.delete('/api/encounters/{id}')
def delete_encounter(id:str,user=Depends(require_user)):
    with db() as c:
        e=get_encounter(c,id);provisional=get_patient(c,e['patient_id'])['provisional'];files=[r['id'] for r in c.execute('SELECT id FROM attachments WHERE encounter_id=?',(id,))];c.execute('DELETE FROM encounters WHERE id=?',(id,));audit(c,'encounter_deleted',id)
        if provisional and not c.execute('SELECT 1 FROM encounters WHERE patient_id=?',(e['patient_id'],)).fetchone():
            c.execute('DELETE FROM patients WHERE id=?',(e['patient_id'],))
    for file in files:(FILES/file).unlink(missing_ok=True)
    return {'ok':True}

@app.get('/api/scenarios')
def scenarios(user=Depends(require_user)):return [{k:s[k] for k in ['id','title','subtitle','language']} for s in SCENARIOS]
@app.post('/api/scenarios/{scenario_id}/start')
def scenario_start(scenario_id:str,user=Depends(require_user)):
    s=next((s for s in SCENARIOS if s['id']==scenario_id),None)
    if not s:raise HTTPException(404,'Сценарий не найден')
    p=uid();e=uid()
    with db() as c:
        c.execute('INSERT INTO patients VALUES(?,?,?,?,?,?)',(p,s['patient']['name'],s['patient']['birth_date'],s['patient']['note'],1,now()))
        c.execute('INSERT INTO encounters VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',(e,p,s['title'],now(),'draft',s['id'],dump(s['segments']),1,dump(empty_card()),None,'',now()))
        audit(c,'demo_started',e);return encounter_detail(c,e)
@app.post('/api/demo/reset')
def reset_demo(user=Depends(require_user)):
    with db() as c:
        files=[r['id'] for r in c.execute('SELECT a.id FROM attachments a JOIN encounters e ON a.encounter_id=e.id JOIN patients p ON p.id=e.patient_id WHERE p.demo=1')]
        c.execute('DELETE FROM patients WHERE demo=1');audit(c,'demo_reset','demo')
    for file in files:(FILES/file).unlink(missing_ok=True)
    return {'ok':True}
@app.post('/api/encounters/{id}/process')
def process(id:str,user=Depends(require_user)):
    with db() as c:
        e=get_encounter(c,id);s=next((s for s in SCENARIOS if s['id']==e['scenario_id']),None)
        if not s:raise HTTPException(422,'Для ручного текста нет автоматического провайдера. Заполните карточку вручную или откройте учебный пример.')
        if e['transcript']!=s['segments']:raise HTTPException(422,'Текст примера изменён. Заглушка не анализирует произвольные изменения; используйте ручную карточку или новый учебный пример.')
        active=c.execute("SELECT id FROM jobs WHERE encounter_id=? AND status IN ('queued','running') AND input_version=?",(id,e['input_version'])).fetchone()
        if active:return {'id':active['id']}
        job=uid();c.execute('INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?)',(job,id,e['input_version'],s['id'],'queued',time.time(),None,None));audit(c,'processing_started',job)
        return {'id':job}
@app.get('/api/jobs/{id}')
def job_status(id:str,user=Depends(require_user)):
    with db() as c:
        r=c.execute('SELECT * FROM jobs WHERE id=?',(id,)).fetchone()
        if not r:raise HTTPException(404,'Задача не найдена')
        j=dict(r)
        if j['status'] in ['queued','running']:
            elapsed=time.time()-j['created_at'];j['status']='running' if elapsed<1.6 else 'completed'
            if j['status']=='completed':
                s=next(s for s in SCENARIOS if s['id']==j['scenario_id']);e=get_encounter(c,j['encounter_id'])
                result={'mode':'mock','provider':'prepared-scenarios-v1','input_version':j['input_version'],'summary':s['summary'],'suggestions':s['suggestions'],'missing':s['missing'],'translation':s['translation'],'card':{k:{'value':v,'status':'conflict' if 'Противоречие' in v else 'mock','source':source} for k,v,source in zip(FIELDS,s['values'],s['sources'])}}
                # Preserve every manually edited/confirmed field; keep raw result independently.
                merged={k:(e['card'][k] if e['card'][k]['status'] in ['manual','confirmed'] else result['card'].get(k,e['card'][k])) for k in FIELDS}
                c.execute('UPDATE encounters SET analysis=?,card=? WHERE id=?',(dump(result),dump(merged),j['encounter_id']));j['result']=dump(result);audit(c,'processing_completed',id)
            c.execute('UPDATE jobs SET status=?,result=? WHERE id=?',(j['status'],j['result'],id))
        j['result']=json.loads(j['result']) if j['result'] else None;return j

@app.post('/api/encounters/{id}/attachments')
async def upload(id:str,file:UploadFile=File(...),user=Depends(require_user)):
    with db() as c:get_encounter(c,id)
    content=await file.read(20*1024*1024+1);await file.close()
    if len(content)>20*1024*1024:raise HTTPException(413,'Максимальный размер вложения — 20 МБ')
    if content.startswith(b'%PDF-'):mime='application/pdf'
    elif content.startswith(b'\x89PNG\r\n\x1a\n'):mime='image/png'
    elif content.startswith(b'\xff\xd8\xff'):mime='image/jpeg'
    else:raise HTTPException(422,'Поддерживаются PDF, PNG и JPEG. Формат файла не распознан.')
    name=Path(file.filename or 'attachment').name[:200];fid=uid();path=FILES/fid
    path.write_bytes(content)
    os.chmod(path,0o600)
    try:
        with db() as c:c.execute('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)',(fid,id,name,mime,len(content),'Клиника',now()));audit(c,'attachment_uploaded',fid)
    except Exception:path.unlink(missing_ok=True);raise
    return {'id':fid,'name':name,'size':len(content),'mime':mime}
@app.get('/api/attachments/{id}/file')
def attachment_file(id:str,user=Depends(require_user)):
    with db() as c:r=c.execute('SELECT * FROM attachments WHERE id=?',(id,)).fetchone()
    if not r or not (FILES/id).exists():raise HTTPException(404,'Файл не найден')
    return FileResponse(FILES/id,media_type=r['mime'],filename=r['name'],content_disposition_type='inline',headers={'Content-Security-Policy':"sandbox; default-src 'none'"})
@app.delete('/api/attachments/{id}')
def attachment_delete(id:str,user=Depends(require_user)):
    with db() as c:
        if not c.execute('SELECT id FROM attachments WHERE id=?',(id,)).fetchone():raise HTTPException(404,'Файл не найден')
        c.execute('DELETE FROM attachments WHERE id=?',(id,));audit(c,'attachment_deleted',id)
    (FILES/id).unlink(missing_ok=True);return {'ok':True}

class DocumentBody(BaseModel):
    type:str
    language:str='ru'
    study:str=Field(default='',max_length=2000)
    reason:str=Field(default='',max_length=4000)
    notes:str=Field(default='',max_length=10000)
    from_conversation:bool=False
    expected_input_version:int|None=Field(default=None,ge=1)
@app.post('/api/encounters/{id}/documents')
def create_document(id:str,body:DocumentBody,user=Depends(require_user)):
    if body.type not in TITLES or body.language not in ['ru','en']:raise HTTPException(422,'Неизвестный шаблон или язык')
    with db() as c:
        e=get_encounter(c,id);p=get_patient(c,e['patient_id']);profile=json.loads(c.execute("SELECT value FROM settings WHERE key='profile'").fetchone()['value'])
        version=c.execute('SELECT COALESCE(MAX(version),0)+1 FROM documents WHERE encounter_id=? AND type=?',(id,body.type)).fetchone()[0]
        fields=e['card']
        if body.from_conversation:
            if body.expected_input_version!=e['input_version']:
                raise HTTPException(409,'Приём изменился. Обновите документ.')
            if body.type=='protocol':
                from .visit_form_fill import pending_clinical
                fields={**fields}
                for key,value in pending_clinical(e).items():
                    if key not in FIELDS or len(value['value'])>10000:continue
                    fields[key]={'value':value['value'],'status':'proposed','source':None,'evidence':value['evidence']}
        p.pop('document_details',None)  # Administrative identifiers are not part of a visit protocol.
        docid=uid();snapshot={'patient':p,'profile':profile,'fields':fields,'date':e['date'],'type':body.type,'language':body.language,'study':body.study,'reason':body.reason,'notes':'\n\n'.join(part for part in [e['notes'],body.notes] if part),'version_label':f'v{version} · {docid[:8]}','input_version':e['input_version']}
        c.execute('INSERT INTO documents VALUES(?,?,?,?,?,?,?,?)',(docid,id,body.type,TITLES[body.type],version,'draft',dump(snapshot),now()));audit(c,'document_created',docid)
        return {'id':docid}
def get_document(c,id):
    r=c.execute('SELECT * FROM documents WHERE id=?',(id,)).fetchone()
    if not r:raise HTTPException(404,'Документ не найден')
    d=dict(r);d['snapshot']=json.loads(d['snapshot']);return d
@app.get('/api/documents')
def documents(user=Depends(require_user)):
    with db() as c:return [dict(r) for r in c.execute('SELECT d.id,d.encounter_id,d.type,d.title,d.version,d.status,d.created,p.name as patient_name FROM documents d JOIN encounters e ON d.encounter_id=e.id JOIN patients p ON e.patient_id=p.id ORDER BY d.created DESC')]
@app.get('/api/documents/{id}')
def document(id:str,user=Depends(require_user)):
    with db() as c:return get_document(c,id)
@app.post('/api/documents/{id}/review')
def review_document(id:str,user=Depends(require_user)):
    with db() as c:
        d=get_document(c,id);s=d['snapshot']
        if not s['patient']['name'] or not s['profile']['doctor_name'].strip():raise HTTPException(422,'Укажите пациента и имя врача в настройках')
        if s['type']=='referral' and (not s['study'].strip() or not s['reason'].strip()):raise HTTPException(422,'Для направления заполните исследование и основание')
        fields=s['fields']
        if s['type']=='protocol' and any(v['value'].strip() and v['status']!='confirmed' for v in fields.values()):raise HTTPException(422,'Перед проверкой протокола подтвердите заполненные поля карточки и создайте новую версию')
        c.execute("UPDATE documents SET status='reviewed' WHERE id=?",(id,));audit(c,'document_reviewed',id);return {'ok':True}
@app.get('/api/documents/{id}/export/{format}')
def export_document(id:str,format:str,user=Depends(require_user)):
    if format not in ['pdf','docx']:raise HTTPException(404,'Формат не поддерживается')
    with db() as c:
        d=get_document(c,id)
        if d['status']!='reviewed':raise HTTPException(409,'Сначала проверьте документ')
        data=render_pdf(d['snapshot']) if format=='pdf' else render_docx(d['snapshot']);audit(c,'export_'+format,id)
    mime='application/pdf' if format=='pdf' else 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    return Response(data,media_type=mime,headers={'Content-Disposition':f'inline; filename="priem-{id[:8]}.{format}"' if format=='pdf' else f'attachment; filename="priem-{id[:8]}.{format}"'})
@app.delete('/api/documents/{id}')
def delete_document(id:str,user=Depends(require_user)):
    with db() as c:get_document(c,id);c.execute('DELETE FROM documents WHERE id=?',(id,));audit(c,'document_deleted',id)
    return {'ok':True}
class ProfileBody(BaseModel):
    doctor_name:str=Field(min_length=1,max_length=200)
    clinic_name:str=Field(min_length=1,max_length=200)
    specialty:str=Field(default='',max_length=150)
    position:str=Field(default='',max_length=150)
    email:str=Field(default='',max_length=200)
    phone:str=Field(default='',max_length=50)
    clinic_address:str=Field(default='',max_length=300)
    clinic_ogrn:str=Field(default='',pattern=r'^(?:[0-9]{13}|[0-9]{15})?$')
    signature_text:str=Field(default='',max_length=300)
    about:str=Field(default='',max_length=1500)
@app.get('/api/profile')
def profile(user=Depends(require_user)):
    with db() as c:return json.loads(c.execute("SELECT value FROM settings WHERE key='profile'").fetchone()['value'])
@app.put('/api/profile')
def update_profile(body:ProfileBody,user=Depends(require_user)):
    if not body.doctor_name.strip() or not body.clinic_name.strip():raise HTTPException(422,'Заполните имя врача и название клиники')
    with db() as c:c.execute("UPDATE settings SET value=? WHERE key='profile'",(dump(body.model_dump()),));audit(c,'profile_updated','profile')
    return body.model_dump()
@app.get('/api/audit')
def audit_events(user=Depends(require_user)):
    with db() as c:return [dict(r) for r in c.execute('SELECT * FROM audit ORDER BY date DESC LIMIT 100')]
@app.get('/api/backup')
def backup(user=Depends(require_user)):
    buffer=io.BytesIO();tmp=DATA/('backup-'+uid()+'.sqlite3')
    try:
        with LOCK:
            with db() as c:
                target=sqlite3.connect(tmp);c.backup(target)
                target.execute('DELETE FROM sessions');target.commit();target.close()
                expected=[r['id'] for r in c.execute('SELECT id FROM attachments')]
            with zipfile.ZipFile(buffer,'w',zipfile.ZIP_DEFLATED) as z:
                z.write(tmp,'priem.sqlite3')
                for fid in expected:
                    if not (FILES/fid).exists():raise HTTPException(500,'Отсутствует вложение. Копия не создана; проверьте хранилище.')
                    z.write(FILES/fid,'files/'+fid)
                z.writestr('README.txt','Приём backup v1. Contains private data, password hashes and authenticator secrets. Restore only with server stopped, using scripts/restore.py.')
    finally:tmp.unlink(missing_ok=True)
    return Response(buffer.getvalue(),media_type='application/zip',headers={'Content-Disposition':'attachment; filename="priem-backup.zip"'})
# Publicly sourced empty forms still use the workspace session for a consistent API boundary.
from . import form_library
@app.get('/api/library')
def library_catalog(user=Depends(require_user)):
    return form_library.catalog()
@app.get('/api/library/archive')
def library_archive(user=Depends(require_user)):
    return form_library.archive()
@app.get('/api/library/{id}/file')
def library_file(id:str,user=Depends(require_user)):
    return form_library.asset(id)
@app.get('/api/library/{id}/original')
def library_original(id:str,user=Depends(require_user)):
    return form_library.original(id)
@app.get('/api/library/{id}/preview')
def library_preview(id:str,user=Depends(require_user)):
    return form_library.asset(id,preview=True)

@app.get('/api/health')
def health():return {'ok':True,'mode':'integrated'}

account.install(app,db,require_user,encode_password,audit,now)
from . import proposals
proposals.install(app,db,require_user,get_encounter,get_patient,get_document,audit,uid,now)

from . import form_filling
form_filling.install(app,db,require_user,audit,uid,now,get_encounter,get_patient)

