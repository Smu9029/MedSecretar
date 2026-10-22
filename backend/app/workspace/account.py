"""Local account controls: password reauthentication, one-use recovery and TOTP."""
import base64
import hashlib
import hmac
import json
import re
import secrets
import struct
import time
from urllib.parse import quote
from fastapi import Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

class Credentials(BaseModel):
    current:str=Field(max_length=200)
    code:str=Field(default='',max_length=100)
class Identity(Credentials):
    username:str=Field(min_length=3,max_length=64)
class Recovery(BaseModel):
    username:str=Field(max_length=100)
    code:str=Field(max_length=100)
    new:str=Field(min_length=12,max_length=200)
class Verify(BaseModel):code:str=Field(min_length=6,max_length=6)
class SecuritySettings(BaseModel):idle_minutes:int=Field(ge=5,le=240)
class Preferences(BaseModel):
    appearance:str=Field(default='system',pattern='^(system|ivory|stone|night)$')
    density:str=Field(default='comfortable',pattern='^(comfortable|compact)$')
    text_size:str=Field(default='normal',pattern='^(normal|large)$')
    auto_suggestions:bool=True
    reduced_motion:bool=False
    start_page:str=Field(default='dashboard',pattern='^(dashboard|encounters|library)$')

def code_hash(code):return hashlib.sha256(code.strip().replace('-','').upper().encode()).hexdigest()
def totp(secret,counter):
    digest=hmac.new(base64.b32decode(secret),struct.pack('>Q',counter),hashlib.sha1).digest();offset=digest[-1]&15
    return str((struct.unpack('>I',digest[offset:offset+4])[0]&0x7fffffff)%1000000).zfill(6)
def migrate(c):
    columns={r['name'] for r in c.execute('PRAGMA table_info(sessions)')}
    for name,kind in [('created','REAL NOT NULL DEFAULT 0'),('last_seen','REAL NOT NULL DEFAULT 0'),('agent',"TEXT NOT NULL DEFAULT ''")]:
        if name not in columns:c.execute(f'ALTER TABLE sessions ADD COLUMN {name} {kind}')
    c.execute('UPDATE sessions SET created=?,last_seen=? WHERE last_seen=0',(time.time(),time.time()))
    c.executescript('''CREATE TABLE IF NOT EXISTS account_security(user_id TEXT PRIMARY KEY REFERENCES users(id),idle_minutes INTEGER NOT NULL DEFAULT 30, recovery TEXT NOT NULL DEFAULT '[]', totp_secret TEXT NOT NULL DEFAULT '', pending_secret TEXT NOT NULL DEFAULT '',pending_expires REAL NOT NULL DEFAULT 0,last_counter INTEGER NOT NULL DEFAULT -1);
    CREATE TABLE IF NOT EXISTS preferences(user_id TEXT PRIMARY KEY REFERENCES users(id),value TEXT NOT NULL);''')
    c.execute('INSERT OR IGNORE INTO account_security(user_id) SELECT id FROM users')
def factor(c,user,code):
    s=c.execute('SELECT * FROM account_security WHERE user_id=?',(user,)).fetchone()
    if not s['totp_secret']:return True
    counter=int(time.time()//30)
    for n in [counter-1,counter,counter+1]:
        if n>s['last_counter'] and hmac.compare_digest(totp(s['totp_secret'],n),code):
            c.execute('UPDATE account_security SET last_counter=? WHERE user_id=?',(n,user));return True
    codes=json.loads(s['recovery']);hashed=code_hash(code)
    if hashed in codes:
        codes.remove(hashed);c.execute('UPDATE account_security SET recovery=? WHERE user_id=?',(json.dumps(codes),user));return True
    return False
ATTEMPTS={}
def throttle(request,kind):
    key=(kind,request.client.host if request.client else 'local');now=time.time();values=[v for v in ATTEMPTS.get(key,[]) if v>now-300]
    if len(values)>=10:raise HTTPException(429,'Слишком много попыток. Подождите 5 минут.')
    ATTEMPTS[key]=values+[now]

def install(app,db,require_user,encode_password,audit,now):
    def authenticate(c,user,body,request):
        throttle(request,'sensitive')
        u=c.execute('SELECT * FROM users WHERE id=?',(user,)).fetchone()
        if not hmac.compare_digest(u['hash'],encode_password(body.current,u['salt'])) or not factor(c,user,body.code):raise HTTPException(400,'Проверьте текущий пароль и код второго этапа')
        return u
    @app.get('/api/auth/security')
    def security(request:Request,user=Depends(require_user)):
        token=hashlib.sha256(request.cookies.get('priem_session','').encode()).hexdigest()
        with db() as c:
            s=c.execute('SELECT * FROM account_security WHERE user_id=?',(user,)).fetchone()
            u=c.execute('SELECT username FROM users WHERE id=?',(user,)).fetchone()
            sessions=[{'id':r['token'][:16],'current':r['token']==token,'created':r['created'],'last_seen':r['last_seen'],'expires':r['expires'],'agent':r['agent']} for r in c.execute('SELECT * FROM sessions WHERE user_id=? AND expires>? AND last_seen>? ORDER BY last_seen DESC',(user,time.time(),time.time()-s['idle_minutes']*60))]
            return {'username':u['username'],'idle_minutes':s['idle_minutes'],'totp_enabled':bool(s['totp_secret']),'recovery_remaining':len(json.loads(s['recovery'])),'sessions':sessions}
    @app.put('/api/auth/security')
    def settings(body:SecuritySettings,user=Depends(require_user)):
        with db() as c:c.execute('UPDATE account_security SET idle_minutes=? WHERE user_id=?',(body.idle_minutes,user));audit(c,'security_updated',user)
        return body.model_dump()
    @app.delete('/api/auth/sessions/{id}')
    def revoke(id:str,user=Depends(require_user)):
        if not re.fullmatch('[0-9a-f]{16}',id):raise HTTPException(422,'Некорректная сессия')
        with db() as c:c.execute('DELETE FROM sessions WHERE user_id=? AND substr(token,1,16)=?',(user,id));audit(c,'session_revoked',user)
        return {'ok':True}
    @app.post('/api/auth/sessions/revoke-others')
    def others(request:Request,user=Depends(require_user)):
        token=hashlib.sha256(request.cookies.get('priem_session','').encode()).hexdigest()
        with db() as c:c.execute('DELETE FROM sessions WHERE user_id=? AND token!=?',(user,token));audit(c,'other_sessions_revoked',user)
        return {'ok':True}
    @app.put('/api/auth/username')
    def identity(body:Identity,request:Request,user=Depends(require_user)):
        if not re.fullmatch(r'[A-Za-z0-9_.-]{3,64}',body.username):raise HTTPException(422,'Логин: 3–64 латинских символа, цифры, точка, дефис или подчёркивание')
        with db() as c:
            authenticate(c,user,body,request)
            if c.execute('SELECT id FROM users WHERE username=? AND id!=?',(body.username,user)).fetchone():raise HTTPException(409,'Логин недоступен')
            c.execute('UPDATE users SET username=? WHERE id=?',(body.username,user));c.execute('DELETE FROM sessions WHERE user_id=? AND token!=?',(user,hashlib.sha256(request.cookies.get('priem_session','').encode()).hexdigest()));audit(c,'username_changed',user)
        return {'username':body.username}
    @app.post('/api/auth/recovery-codes')
    def recovery_codes(body:Credentials,request:Request,user=Depends(require_user)):
        codes=['-'.join([secrets.token_hex(4).upper() for _ in range(3)]) for _ in range(8)]
        with db() as c:
            authenticate(c,user,body,request);c.execute('UPDATE account_security SET recovery=? WHERE user_id=?',(json.dumps([code_hash(code) for code in codes]),user));audit(c,'recovery_codes_created',user)
        return {'codes':codes}
    @app.post('/api/auth/recover')
    def recover(body:Recovery,request:Request,response:Response):
        throttle(request,'recover')
        with db() as c:
            u=c.execute('SELECT * FROM users WHERE username=?',(body.username,)).fetchone()
            s=c.execute('SELECT recovery FROM account_security WHERE user_id=?',(u['id'],)).fetchone() if u else None
            codes=json.loads(s['recovery']) if s else [];hashed=code_hash(body.code)
            if hashed not in codes:raise HTTPException(400,'Не удалось восстановить доступ. Проверьте логин и резервный код.')
            if body.new.isspace():raise HTTPException(422,'Укажите пароль, отличный от пробелов')
            codes.remove(hashed);salt=secrets.token_hex(16)
            c.execute('UPDATE users SET salt=?,hash=? WHERE id=?',(salt,encode_password(body.new,salt),u['id']))
            c.execute("UPDATE account_security SET recovery=?,totp_secret='',pending_secret='',last_counter=-1 WHERE user_id=?",(json.dumps(codes),u['id']))
            c.execute('DELETE FROM sessions WHERE user_id=?',(u['id'],));audit(c,'account_recovered',u['id'])
        response.delete_cookie('priem_session');return {'ok':True}
    @app.post('/api/auth/totp/setup')
    def setup(body:Credentials,request:Request,user=Depends(require_user)):
        secret=base64.b32encode(secrets.token_bytes(20)).decode()
        with db() as c:
            u=authenticate(c,user,body,request)
            if c.execute('SELECT totp_secret FROM account_security WHERE user_id=?',(user,)).fetchone()['totp_secret']:raise HTTPException(409,'Двухэтапный вход уже включён')
            if not json.loads(c.execute('SELECT recovery FROM account_security WHERE user_id=?',(user,)).fetchone()['recovery']):raise HTTPException(422,'Сначала создайте и сохраните резервные коды')
            c.execute('UPDATE account_security SET pending_secret=?,pending_expires=? WHERE user_id=?',(secret,time.time()+600,user))
        return {'secret':secret,'uri':f'otpauth://totp/{quote("Приём:"+u["username"])}?secret={secret}&issuer={quote("Приём")}&algorithm=SHA1&digits=6&period=30'}
    @app.post('/api/auth/totp/confirm')
    def confirm(body:Verify,request:Request,user=Depends(require_user)):
        throttle(request,'totp-confirm')
        with db() as c:
            s=c.execute('SELECT * FROM account_security WHERE user_id=?',(user,)).fetchone();counter=int(time.time()//30)
            match=next((n for n in [counter-1,counter,counter+1] if s['pending_secret'] and totp(s['pending_secret'],n)==body.code),None)
            if s['pending_expires']<time.time() or match is None:raise HTTPException(400,'Неверный или просроченный код')
            c.execute("UPDATE account_security SET totp_secret=pending_secret,pending_secret='',last_counter=? WHERE user_id=?",(match,user))
            c.execute('DELETE FROM sessions WHERE user_id=? AND token!=?',(user,hashlib.sha256(request.cookies.get('priem_session','').encode()).hexdigest()));audit(c,'totp_enabled',user)
        return {'ok':True}
    @app.post('/api/auth/totp/disable')
    def disable(body:Credentials,request:Request,user=Depends(require_user)):
        with db() as c:
            authenticate(c,user,body,request);c.execute("UPDATE account_security SET totp_secret='',pending_secret='',last_counter=-1 WHERE user_id=?",(user,));c.execute('DELETE FROM sessions WHERE user_id=? AND token!=?',(user,hashlib.sha256(request.cookies.get('priem_session','').encode()).hexdigest()));audit(c,'totp_disabled',user)
        return {'ok':True}
    @app.get('/api/preferences')
    def preferences(user=Depends(require_user)):
        with db() as c:r=c.execute('SELECT value FROM preferences WHERE user_id=?',(user,)).fetchone()
        return json.loads(r['value']) if r else Preferences().model_dump()
    @app.put('/api/preferences')
    def preferences_update(body:Preferences,user=Depends(require_user)):
        with db() as c:c.execute('INSERT OR REPLACE INTO preferences VALUES(?,?)',(user,json.dumps(body.model_dump())));audit(c,'preferences_updated',user)
        return body.model_dump()
