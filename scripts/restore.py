"""Restore to a new directory, never overwrite a running/existing workspace."""
import argparse
import json
import sys
import os
import re
import sqlite3
import zipfile
from pathlib import Path

parser=argparse.ArgumentParser(description='Restore a Priem backup into a NEW directory. Stop the server first.')
parser.add_argument('archive',type=Path)
parser.add_argument('destination',type=Path)
a=parser.parse_args()
if a.destination.exists():parser.error('Destination already exists. Choose a new directory; nothing will be overwritten.')
with zipfile.ZipFile(a.archive) as z:
    if 'priem.sqlite3' not in z.namelist():parser.error('Not a Priem backup: missing database')
    if any(not (n in ['priem.sqlite3','README.txt','medical-records.json'] or re.fullmatch(r'files/[0-9a-f]{32}',n)) for n in z.namelist()):parser.error('Unexpected archive path')
    if sum(x.file_size for x in z.infolist())>1024*1024*1024:parser.error('Archive exceeds 1 GB restore limit')
    a.destination.mkdir(parents=True,mode=0o700)
    (a.destination/'files').mkdir(mode=0o700)
    for name in z.namelist():
        path=a.destination/name
        path.write_bytes(z.read(name));os.chmod(path,0o600)
con=sqlite3.connect(a.destination/'priem.sqlite3')
if con.execute('PRAGMA integrity_check').fetchone()[0]!='ok':raise RuntimeError('Database integrity check failed. Do not use this restore.')
for row in con.execute('SELECT id FROM attachments'):
    if not (a.destination/'files'/row[0]).is_file():raise RuntimeError('Missing attachment '+row[0])
con.execute('DELETE FROM sessions');con.commit();con.close()
medical=a.destination/'medical-records.json'
if medical.exists():
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))
    os.environ['DATABASE_URL']='sqlite:///'+str((a.destination/'medsecretar.db').resolve())
    from app.db import init_db, SessionLocal, Encounter
    from app.models import EncounterView
    records=[EncounterView.model_validate(item) for item in json.loads(medical.read_text())]
    init_db()
    with SessionLocal() as session:
        for record in records:
            values=record.model_dump(mode='json')
            values['created_at']=record.created_at
            values['confirmed_at']=record.confirmed_at
            session.add(Encounter(**values))
        session.commit()
print('Restored to',a.destination.resolve())
print('Start with PRIEM_DATA_DIR pointing to this directory and DATABASE_URL=sqlite:///'+str((a.destination/'medsecretar.db').resolve())+'. Sign in again.')
