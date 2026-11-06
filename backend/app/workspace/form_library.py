"""Local, versioned blank-form assets. Never downloads external files at request time."""
import io
import json
import zipfile
from pathlib import Path
from fastapi import HTTPException
from fastapi.responses import FileResponse, Response
from .assets import restore_library
restore_library()
LIBRARY=Path(__file__).resolve().parent/'library'
def catalog():
    path=LIBRARY/'catalog.json'
    return json.loads(path.read_text()) if path.exists() else []
def form_by_id(id):
    result=next((f for f in catalog() if f['id']==id),None)
    if result is None:raise HTTPException(404,'Бланк не найден')
    return result
def asset(id,preview=False):
    form=form_by_id(id)
    path=LIBRARY/('previews' if preview else 'files')/(form['id']+('.webp' if preview else '.pdf'))
    if not path.is_file():raise HTTPException(404,'Файл бланка недоступен')
    headers={} if preview else {'Content-Disposition':f'inline; filename="blank-{form["id"]}.pdf"'}
    return FileResponse(path,media_type='image/webp' if preview else 'application/pdf',headers=headers)
def original(id):
    form=form_by_id(id)
    path=LIBRARY/'sources'/form['original_source_file']
    if not path.is_file():raise HTTPException(404,'Оригинал недоступен')
    return FileResponse(path,filename=path.name,media_type='application/pdf' if path.suffix=='.pdf' else 'application/msword')
def archive():
    buffer=io.BytesIO()
    with zipfile.ZipFile(buffer,'w',zipfile.ZIP_DEFLATED) as bundle:
        bundle.writestr('catalog.json',json.dumps(catalog(),ensure_ascii=False,indent=2))
        readme=LIBRARY/'README.md'
        if readme.exists():bundle.write(readme,'README.md')
        sources=set()
        for f in catalog():
            path=LIBRARY/'files'/(f['id']+'.pdf')
            if not path.exists():raise HTTPException(500,'Один из файлов отсутствует; архив не создан')
            bundle.write(path,'forms/'+path.name)
            sources.add(f['original_source_file'])
            sources.add(f['source_file'])
        for name in sorted(sources):
            path=LIBRARY/'sources'/name
            if not path.exists():raise HTTPException(500,'Исходный файл отсутствует; архив не создан')
            bundle.write(path,'sources/'+name)
    return Response(buffer.getvalue(),media_type='application/zip',headers={'Content-Disposition':'attachment; filename="priem-blank-forms.zip"'})
