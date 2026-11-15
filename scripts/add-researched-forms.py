"""Import the explicitly reviewed 2026-11-14 Chrome research, without network access.

Original downloads must be in --downloads. Word originals are converted separately
with LibreOffice; --converted points to that directory. No patient data is added.
"""
import argparse
import hashlib
import importlib.util
import json
import shutil
import tarfile
from pathlib import Path

import fitz
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / 'backend/app/workspace/library'
CHAT = 'https://chatgpt.com/c/6af83535-9398-83ed-ac76-4fee10eaec5e'
TOMSK = 'https://www.odbtomsk.ru/patients/laboratory-research'
KRASNODAR = 'https://dgkb-krd.ru/informatsiya-dlya-patsientov/sots-laboratoriya/24-obraztsy-blankov'
SFR = 'https://sfr.gov.ru/order/law_accidents/regulatory_acts/~12276'
SOURCES = {
    'driver': ('blank-spravki-voditeley-2024-02.pdf', 'ППТ.ру', 'https://ppt.ru/amp/art/spravka/kak-vyglyadit-meditsinskaya-spravka-dlya-voditeley', 'https://ppt.ru/fls/117789/blank-spravki-voditeley-2024-02.pdf'),
    'weapon': ('appendixes1104.doc', 'Минздрав Кировской области', 'https://www.medkirov.ru/docs/id/37519C-2022', 'https://www.medkirov.ru/docs/id/37519C-2022/$File/appendixes1104.doc'),
    'child-check': ('karta-profosmotra-nesovershennoletnego.pdf', 'СШОР «Невские звёзды»', 'https://starsspb.ru/medicina', 'https://starsspb.ru/pdf/med/karta-profosmotra-nesovershennoletnego.pdf'),
    'physical-group': ('forma-meditsinskogo-zaklyucheniya-dlya-zanyatii-fizkulturoi-2025.pdf', 'СШОР «Невские звёзды»', 'https://starsspb.ru/medicina', 'https://starsspb.ru/pdf/med/forma-meditsinskogo-zaklyucheniya-dlya-zanyatii-fizkulturoi-2025.pdf'),
    'pool': ('spravka-v-basseyn.doc', 'Бланкер.ру', 'https://blanker.ru/doc/spravka-v-basseyn', 'https://blanker.ru/files/spravka-v-basseyn.doc'),
    'infection': ('forma_058u-1copy.doc', 'Бланкер.ру', 'https://blanker.ru/doc/forma-058u', 'https://blanker.ru/files/forma_058u-1copy.doc'),
    'oncology': ('onko_izveshenie.pdf', '4 Ортопеда', 'https://www.4ortopeda.ru/blanki/', 'https://www.4ortopeda.ru/blanki/onko_izveshenie.pdf'),
    'injury': ('10_Prikaz_Minzdrava_Rossii_ot_11-04-2025_N_196n_Ob_utverjdenii.pdf', 'Социальный фонд России', SFR, 'https://sfr.gov.ru/files/branches/kirov/2025/3/10_Prikaz_Minzdrava_Rossii_ot_11-04-2025_N_196n_Ob_utverjdenii.pdf'),
    'bacteria': ('bacteriological.pdf', 'Областная детская больница Томска', TOMSK, 'https://www.odbtomsk.ru/images/documents/laboratory-directions/bacteriological.pdf'),
    'biochemistry': ('biochemical.pdf', 'Областная детская больница Томска', TOMSK, 'https://www.odbtomsk.ru/images/documents/laboratory-directions/biochemical.pdf'),
    'hemostasis': ('hemostasis.pdf', 'Областная детская больница Томска', TOMSK, 'https://www.odbtomsk.ru/images/documents/laboratory-directions/hemostasis.pdf'),
    'st1': ('b_157_202108.pdf', 'ДГКБ Краснодара', KRASNODAR, KRASNODAR + '?download=139:blank-napravleniya-oms-forma-st-1'),
    'mb1': ('b_156_202108.pdf', 'ДГКБ Краснодара', KRASNODAR, KRASNODAR + '?download=141:blank-napravleniya-oms-forma-mb-1'),
    'pcr': ('b_172_202108.pdf', 'ДГКБ Краснодара', KRASNODAR, KRASNODAR + '?download=145:blank-napravleniya-oms-forma-ptsr-oms'),
    'hematology': ('Направление на исследование в молекулярную гематологию 2026.pdf', 'НМИЦ гематологии Минздрава России', 'https://blood.ru/patsientu/diagnosticheskie-issledovaniya/laboratornye-issledovaniya/pravila-napravleniya-i-priema-biomateriala-v-laboratoriyu-molekulyarnoy-gematologii/', 'https://blood.ru/documents/2patient/Направление%20на%20исследование%20в%20молекулярную%20гематологию%202026.pdf'),
    'prenatal': ('dxa0yn2h3qlxpugclkiwuo4d3zdwyjrl.pdf', 'Лаборатория ЕМЛ', 'https://e-m-l.ru/information/blanks/', 'https://e-m-l.ru/upload/iblock/a45/dxa0yn2h3qlxpugclkiwuo4d3zdwyjrl.pdf'),
    'pathology': ('81trrnzpbgkflq0f1ywketm2yuno9nl8.pdf', 'Лаборатория ЕМЛ', 'https://e-m-l.ru/information/blanks/', 'https://e-m-l.ru/upload/iblock/4fb/81trrnzpbgkflq0f1ywketm2yuno9nl8.pdf'),
}
# key, code, title, category, region, scope, pages (1-based, None = entire PDF).
FORMS = [
    ('driver','003-В/у','Медицинское заключение для водителя','Водителям','Общероссийские','general',None),
    ('weapon','002-О/у','Заключение об отсутствии противопоказаний к владению оружием','Освидетельствование','Общероссийские','general',[1,2]),
    ('weapon','003-О/у','Заключение об отсутствии наркотических средств','Освидетельствование','Общероссийские','general',[4,5]),
    ('child-check','030-ПО/у','Карта профилактического осмотра несовершеннолетнего','Детям','Общероссийские','general',None),
    ('physical-group','Физкультура','Заключение о медицинской группе для физкультуры','Детям','Общероссийские','general',None),
    ('pool','Бассейн','Справка для посещения бассейна','Спорт','Общероссийские','general',None),
    ('infection','058/у','Экстренное извещение об инфекционном заболевании — исторический образец','Извещения','Общероссийские','general',None),
    ('oncology','090/у','Извещение о впервые выявленном злокачественном новообразовании','Извещения','Общероссийские','general',None),
    ('injury','315-1/у','Заключение о тяжести производственной травмы','Травмы','Общероссийские','general',[2]),
    ('injury','316-1/у','Заключение об итоговом диагнозе после производственной травмы','Травмы','Общероссийские','general',[3,4]),
    ('bacteria','ТО · бактериология','Направление на бактериологические и серологические исследования','Лаборатория','Томская область','clinic',None),
    ('biochemistry','ТО · биохимия','Направление на биохимические исследования','Лаборатория','Томская область','clinic',None),
    ('hemostasis','ТО · гемостаз','Направление на исследование гемостаза','Лаборатория','Томская область','clinic',None),
    ('st1','СТ-1','Направление на лабораторные исследования по ОМС','Лаборатория','Краснодарский край','clinic',None),
    ('mb1','МБ-1','Направление на микробиологические исследования по ОМС','Лаборатория','Краснодарский край','clinic',None),
    ('pcr','ПЦР-ОМС','Направление на ПЦР-исследования по ОМС','Лаборатория','Краснодарский край','clinic',None),
    ('hematology','НМИЦ · гематология','Направление на молекулярно-генетическое исследование','Лаборатория','Москва','clinic',None),
    ('prenatal','ЕМЛ · скрининг','Направление на пренатальный скрининг трисомий','Беременность','Санкт-Петербург','clinic',None),
    ('pathology','ЕМЛ · патология','Направление на патолого-анатомическое исследование','Лаборатория','Санкт-Петербург','clinic',None),
]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(__doc__)
    parser.add_argument('--downloads', type=Path, required=True)
    parser.add_argument('--converted', type=Path, required=True)
    parser.add_argument('--install', action='store_true')
    args = parser.parse_args()
    manifest = json.loads(Path(__file__).with_name('form-sources-2026-11-14.json').read_text())
    for key, source in SOURCES.items():
        if sha(args.downloads/source[0]) != manifest[key]['sha256']:
            raise ValueError(f'Original changed: {key}; review required before import')
    out = ROOT / 'output/forms-2026-11-14'
    for sub in ('sources', 'files', 'previews'):
        (out / sub).mkdir(parents=True, exist_ok=True)
    if (out/'catalog.json').exists():
        for old in json.loads((out/'catalog.json').read_text()):
            for sub,ext in [('files','.pdf'),('previews','.webp')]:
                (out/sub/(old['id']+ext)).unlink(missing_ok=True)
    entries = []
    for key, code, title, category, region, scope, selected in FORMS:
        filename, source, page_url, file_url = SOURCES[key]
        original = args.downloads / filename
        source_name = 'research-20261114-' + key + original.suffix
        shutil.copy2(original, out / 'sources' / source_name)
        converted = original.suffix == '.doc'
        pdf = args.converted / (original.stem + '.pdf') if converted else original
        pdf_name = 'research-20261114-' + key + '.pdf'
        if converted:
            shutil.copy2(pdf, out / 'sources' / pdf_name)
        else:
            pdf_name = source_name
        id = 'research-20261114-' + key + '-' + hashlib.sha256(code.encode()).hexdigest()[:8]
        source_doc = fitz.open(pdf)
        pages = selected or list(range(1, len(source_doc) + 1))
        dest = out / 'files' / (id + '.pdf')
        if key == 'weapon':
            # LibreOffice spills the stamp/signature onto a nearly empty page.
            # Stack both vector content areas on A4, preserving every field.
            doc = fitz.open()
            target = doc.new_page(width=595.28, height=841.89)
            clips = []
            for number in pages:
                blocks = source_doc[number-1].get_text('blocks')
                rect = fitz.Rect(blocks[0][:4])
                for block in blocks[1:]:
                    rect |= fitz.Rect(block[:4])
                rect = (rect + (-3,-3,3,3)) & source_doc[number-1].rect
                clips.append(rect)
            scale = min(535/max(r.width for r in clips), 775/(sum(r.height for r in clips)+16))
            y = 30
            for number, clip in zip(pages,clips):
                width,height = clip.width*scale,clip.height*scale
                x = (595.28-width)/2
                target.show_pdf_page(fitz.Rect(x,y,x+width,y+height),source_doc,number-1,clip=clip)
                y += height+16*scale
            doc.save(dest)
            doc.close()
        elif pages == list(range(1, len(source_doc) + 1)):
            shutil.copy2(pdf, dest)
        else:
            doc = fitz.open()
            for number in pages:
                doc.insert_pdf(source_doc, from_page=number-1, to_page=number-1)
            doc.save(dest)
            doc.close()
        doc = fitz.open(dest)
        pix = doc[0].get_pixmap(matrix=fitz.Matrix(1.5,1.5), alpha=False)
        Image.frombytes('RGB', [pix.width,pix.height], pix.samples).save(out / 'previews' / (id + '.webp'), quality=86)
        note = 'Пустой бланк из открытой публикации. Актуальность редакции и применимость требуют сверки в принимающей организации.'
        if converted:
            note += ' PDF получен конвертацией оригинального DOC в LibreOffice; оригинал сохранён.'
        if key == 'weapon':
            note += ' Две страницы конвертации сведены на один A4 без изменения текста и полей, включая подпись и М.П. Бумажный образец не заменяет электронное заключение и установленный порядок освидетельствования.'
        if key == 'driver':
            note += ' В источнике не заполнены реквизиты утверждающего приказа. Обычная распечатка не заменяет защищённый бланк.'
        if key == 'infection':
            note += ' Исторический бланк Минздрава СССР 1980 года; не подтверждён как действующая редакция.'
        entries.append(dict(id=id,code=code,title=title,category=category,description=title+'.',aliases=[code,key],status='archive' if key=='infection' else 'reference',status_label='Архивная редакция' if key=='infection' else 'Требует сверки',order='Реквизиты редакции указаны в оригинале; актуальность требует сверки',source_name=source,source_url=file_url,source_page_url=page_url,source_file=pdf_name,original_source_file=source_name,source_pages=pages,pages=len(doc),checked_at='2026-11-14',note=note,original_sha256=sha(original),source_sha256=sha(pdf),sha256=sha(dest),region=region,scope=scope,research_chat=CHAT))
        doc.close()
        source_doc.close()
    (out/'catalog.json').write_text(json.dumps(entries,ensure_ascii=False,indent=2)+'\n')
    report = ['# Дополнительные бланки: проверка 14.11.2026','',f'Поиск выполнен через [ChatGPT в Chrome]({CHAT}) в режиме «Чат». Получен завершённый ответ; затем скачаны и проверены оригиналы.','',f'19 новых форм из 17 оригинальных файлов, 10 источников. Общеклиническое направление Томска исключено как повтор существующего бланка.','', 'Статус «Требует сверки» означает проверенный скачанный пустой файл, но не подтверждение юридической актуальности. 058/у сохранена как исторический образец. Утверждения ChatGPT о смене приказов в 2026–2027 годах не перенесены в каталог без самостоятельной нормативной проверки.','', 'В ответе ChatGPT форма 316-1/у указана только на странице 3. Проверка оригинала показала продолжение с подписью на странице 4: сохранены обе страницы. Оружейный DOC скачан со страницы ведомства без добавленного ChatGPT utm_source; с этим параметром сайт возвращал ошибку.','', '| Бланк | Источник | Оригинал | PDF для просмотра | Страниц |','|---|---|---|---|---|']
    for e in entries:
        report.append(f"| {e['code']} — {e['title']} | [{e['source_name']}]({e['source_page_url']}) | [файл]({e['source_url']}) | [PDF](files/{e['id']}.pdf) | {e['pages']} |")
    report += ['', 'Сохранены оригинальные реквизиты, инструкции и подписи полей; данные пациентов, печати и подписи не вносились. Для DOC сохранён оригинал и отдельно PDF конвертации. Федеральные формы не названы региональными по месту размещения копии. Локальные направления помечены как формы учреждения.', '']
    (out/'README.md').write_text('\n'.join(report))
    if args.install:
        existing = json.loads((LIB/'catalog.json').read_text())
        new_ids = {e['id'] for e in entries}
        existing = [e for e in existing if e['id'] not in new_ids]
        for sub in ('sources','files','previews'):
            shutil.copytree(out/sub, LIB/sub, dirs_exist_ok=True)
        (LIB/'catalog.json').write_text(json.dumps(existing+entries,ensure_ascii=False,indent=2)+'\n')
        (LIB/'research-20261114.json').write_text(json.dumps(entries,ensure_ascii=False,indent=2)+'\n')
        spec=importlib.util.spec_from_file_location('form_layout_builder', ROOT/'backend/scripts/build_form_layouts.py')
        builder=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(builder)
        layout_path=LIB.parent/'form_layouts.json'
        layouts=json.loads(layout_path.read_text())
        cache=out/'layout-cache'
        cache.mkdir(exist_ok=True)
        for entry in entries:
            fields=[field for page in range(entry['pages']) for field in builder.page_layout(entry,page,cache,None)]
            protected=[f for f in fields if f['kind']=='protected']
            fields=[f for f in fields if f['kind']=='protected' or not any(p['page']==f['page'] and builder.overlaps(f['box'],p['box']) for p in protected)]
            layouts['forms'][entry['id']]={'pdf_sha256':entry['sha256'],'fields':fields}
        layout_path.write_text(json.dumps(layouts,ensure_ascii=False,indent=2)+'\n')
        readme=LIB/'README.md'
        old=readme.read_text().split('\n## Пополнение 14.11.2026')[0]
        readme.write_text(old+'\n## Пополнение 14.11.2026\n\nДобавлены 19 пустых форм из 17 оригиналов (10 источников), всего 56 позиций. Источники и хеши: `research-20261114.json`. Новые формы требуют сверки актуальности; 058/у — исторический образец. Оригинальные DOC сохранены рядом с PDF конвертации. Форма 316-1/у включает обе страницы приложения (3–4), включая подпись.\n')
        bundle = ROOT/'backend/app/library.bundle.tar.xz'
        with tarfile.open(bundle,'w:xz') as archive:
            for path in sorted(LIB.rglob('*')):
                if path.is_file() and path.name != '.bundle-sha256':
                    archive.add(path,arcname=str(path.relative_to(LIB)))
        (LIB/'.bundle-sha256').write_text(sha(bundle))
        docs=ROOT/'docs'
        docs.mkdir(exist_ok=True)
        (docs/'FORM_RESEARCH_2026-11-14.md').write_text('\n'.join(report).replace('(files/', '(../backend/app/workspace/library/files/'))
    print(json.dumps({'forms':len(entries),'pages':sum(e['pages'] for e in entries),'sources':len(SOURCES),'installed':args.install},ensure_ascii=False))


if __name__=='__main__':
    main()
