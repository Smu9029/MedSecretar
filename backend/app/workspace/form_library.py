"""Local, versioned blank-form assets. Never downloads external files at request time."""
import io
import json
import zipfile
from functools import lru_cache
from pathlib import Path
from fastapi import HTTPException
from fastapi.responses import FileResponse, Response
from .assets import restore_library
restore_library()
LIBRARY=Path(__file__).resolve().parent/'library'
def _stat(path):
    try:
        st=path.stat()
        return path, st.st_mtime_ns, st.st_size, st.st_ctime_ns
    except FileNotFoundError:
        return path, 0, 0, 0

@lru_cache(maxsize=4)
def _catalog(base, supplement, meta):
    def read(key, default):
        return json.loads(key[0].read_text()) if key[1] else default
    extra=read(meta, {})
    items=[{**row, **extra.get(row['id'], {})} for row in read(base, [])+read(supplement, [])]
    by_id={item['id']:item for item in items}
    if len(by_id)!=len(items):
        raise RuntimeError('Повторяющийся идентификатор бланка')
    return items, by_id

def _index():
    return _catalog(_stat(LIBRARY/'catalog.json'), _stat(LIBRARY/'catalog_202612.json'), _stat(Path(__file__).with_name('form_catalog_meta.json')))
def catalog():
    return _index()[0]
def form_by_id(id):
    result=_index()[1].get(id)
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
