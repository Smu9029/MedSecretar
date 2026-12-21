"""Publish an aggregate QA report and compact evidence ZIP from real synthetic visits (never include patient files)."""
import csv,json,sys,zipfile
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.utils import simpleSplit,ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import Image
here=Path(__file__).resolve().parents[2];p=Path(sys.argv[1]).resolve();z=json.loads((p/'validation.json').read_text())
forms=list(csv.DictReader((p/'by-form.csv').open(encoding='utf-8-sig')));pages=list(csv.DictReader((p/'by-page.csv').open(encoding='utf-8-sig')));guide=json.loads((p/'guide.json').read_text())
if (z['forms'],z['pages'],z.get('full_visible'),len(z['native_print']))!=(91,233,233,91):raise SystemExit('Do not publish an incomplete audit')
for name,file in [('A','Arial.ttf'),('B','Arial Bold.ttf')]:pdfmetrics.registerFont(TTFont(name,str(Path('/System/Library/Fonts/Supplemental')/file)))
out=p/'Приём — проверка 91 бланка.pdf';c=Canvas(str(out),pagesize=A4);W,H=A4
c.setTitle('Приём • сквозная проверка каталога • 11.12.2026');c.setAuthor('Приём / QA')
def ink(hex):c.setFillColor(colors.HexColor(hex))
def text(x,y,t,size=10,bold=False,col='#192728'):
 ink(col);c.setFont('B' if bold else 'A',size);c.drawString(x,y,t)
def para(x,y,t,w=490,size=11):
 for line in simpleSplit(t,'A',size,w):text(x,y,line,size);y-=size*1.46
 return y-9
def page(i,sec,title):
 ink('#f8faf8');c.rect(0,0,W,H,fill=1,stroke=0);text(42,H-46,'ПРИЁМ     /     ПРОВЕРКА КАТАЛОГА',9,True,'#265d5c');text(432,H-46,'11 ДЕКАБРЯ 2026',8);text(42,H-89,sec,10,True,'#42746b');text(42,H-129,title,27,True)
 c.setStrokeColor(colors.HexColor('#cad9d5'));c.line(42,52,W-42,52);text(42,36,'Изолированные синтетические приёмы · без пользовательской БД',8,False,'#536866');text(W-74,36,f'0{i} / 03',8,True)
def stat(x,num,lab):
 text(x,H-204,str(num),31,True,'#13574d');text(x,H-225,lab,10,False,'#40514e')
def bullet(y,title,body):
 text(44,y,title,13,True);return para(44,y-22,body,498)
page(1,'01  /  Фактический охват','От выбора бланка до печати');stat(42,z['forms'],'PDF-бланк');stat(220,z['pages'],'страницы');stat(397,len(guide),'карточек')
y=H-290;y=bullet(y,'Как проверяли','Браузер сам последовательно выбирал каждый бланк из поиска реального экрана приёма. Это не ручное заполнение каждой строки и не проверка только через API. Для каждой страницы сохранён снимок после прокрутки, декодирования изображения и появления листа в области просмотра.')
y=bullet(y,'Правка и возврат',f'На каждом из {z["edited"]} бланков внесли одну контрольную правку. Проверили автосохранение, закрытие и повторное открытие; в выгруженном PDF искали значение в прямоугольнике именно этого поля. Смена масштаба и возврат к листу также проверены.')
y=bullet(y,'Что сравнили',f'{z["editable"]:,} редактируемых областей сопоставили с картами разметки по каждой странице; {z["protected"]:,} защищённых областей проверили на отсутствие редактирования и автоматической вставки. Каждый лист повторно снят при полностью видимых верхней и нижней границах. Такое сравнение не доказывает, что исходная карта вручную размечена идеально.'.replace(',',' '))
y=bullet(y,'Помимо браузера','Прошли 440 backend-тестов и 35 frontend-тестов. Отдельный тест движка использует шесть синтетических приёмов на каждый бланк (546 сочетаний): пропуски, спорные сведения, неподтверждённые записи, неверная дата и очень длинный текст.')
y=bullet(y,'Что прикладываем','В ZIP: таблицы по всем бланкам и страницам, результат сравнения, проверка справочника и контактные листы. Внутри также все 233 полноразмерных снимка: их пути указаны в таблице by-page.csv. Скачанные и напечатанные PDF сохранены отдельно в проекте.')
c.showPage();page(2,'02  /  Печать и ограничения','Исправление и контроль')
n=z['native_print'];mix=[r for r in n if r['mixed_sizes']];visual=[float(r['correlation']) for r in pages if r['correlation'] not in ('','-1')];maxgeom=max(float(r['geometry_error']) for r in pages)
y=H-174;y=bullet(y,'Исправили печать разноформатных страниц','До проверки браузер задавал всем листам документа один и тот же бумажный формат, взятый с первой страницы. Теперь каждому листу назначается собственный размер. Также исправили молчаливую печать повреждённой картинки: печать блокируется, выводится сообщение, повторная попытка после устранения сбоя работает.')
y=bullet(y,'Два независимых маршрута печати',f'У всех {len(forms)} форм прокликали «Проверить лист» → «Подтвердить бланк» → «PDF» и «Печать», проверили {z["pages"]} изображений печатной версии. Для {len(n)} бланков ({sum(r["pages"] for r in n)} стр.), включая {len(mix)} разноформатных, дополнительно создали PDF через нативную печать Chromium и сравнили размеры страниц и их содержимое с экспортом. Это электронная печать, не бумажный принтер.')
y=bullet(y,'Измерения',f'Наибольшее расхождение экранной геометрии области с её картой: {maxgeom*100:.3f}% стороны листа. Максимальное расхождение физического размера в контрольных PDF Chromium: {max(r["size_error_pt"] for r in n):.2f} пункта (1 пункт = 1/72 дюйма). Это не утверждение о попиксельном совпадении шрифтов.')
y=bullet(y,'Справочник и неоднозначный код',f'Открыли {sum(g["ok"] for g in guide)}/{len(guide)} карточек, проверили {sum(len(g["opened"]) for g in guide)} переходов на конкретные PDF. При вводе «0/78у» приложение не подставляет наугад справку для вуза. Региональные, исторические и локальные формы не уравниваются с федеральными.')
y=bullet(y,'Чего не проверяет этот прогон','Одна правка на каждый бланк не доказывает корректность клинического автозаполнения всех полей из любой беседы. Синтетический приём не содержит реальных диагнозов, подписей и идентификаторов. Защищённые области не заполнялись.')
c.showPage();page(3,'03  /  Свидетельства','Два листа из прогона')
cols=[('088-2022',13),('consent-1051',2)]
for i,(id,num) in enumerate(cols):
 x=42+i*262;im=Image.open(p/id/f'page-{num}.jpg').convert('RGB');r=next(r for r in pages if r['id']==id and int(r['page'])==num);sw=round(im.height*int(r['width'])/int(r['height']));left=max(0,(im.width-sw)//2);im=im.crop((left,0,min(left+sw,im.width),im.height));ww=236;hh=ww*im.height/im.width;hh=min(hh,350);ww=hh*im.width/im.height;ink('#e6eeea');c.rect(x-2,H-516,239,354,fill=1,stroke=0);c.drawImage(ImageReader(im),x,H-514,ww,hh,preserveAspectRatio=True,anchor='c');text(x,H-540,r['code']+f'  ·  страница {num}',10,True)
y=H-578;y=para(44,y,'Справа — не ошибка загрузки. На второй странице исходного согласия 1051н находятся только заголовок приложения и строка «(дата оформления)». Их присутствие сверено с исходным PDF. На втором листе томского бланка цитометрии в исходнике только две рамки без текста. Слева — последняя страница направления, появившаяся при прокрутке.',499,11)
y=para(44,y,'Полная галерея разбита на листы по 12 миниатюр. Поиск по by-page.csv по коду и номеру страницы даёт путь к соответствующему снимку; by-form.csv содержит проверку сохранения, выгрузки и печати.',499,11)
c.showPage();c.save()
with zipfile.ZipFile(p/'Приём — доказательства проверки.zip','w',zipfile.ZIP_DEFLATED) as zz:
 for f in [out,p/'by-form.csv',p/'by-page.csv',p/'guide.json',p/'validation.json']+sorted((p/'contact').glob('sheet-*.jpg'))+sorted(p.glob('*/page-*.jpg')):
  zz.write(f,f.relative_to(p))
with zipfile.ZipFile(p/'Приём — доказательства проверки.zip') as zz:
 assert zz.testzip() is None and sum('/page-' in n and n.endswith('.jpg') for n in zz.namelist())==233
if out.stat().st_size<20000:raise ValueError('no evidence inserted')
print(out.name,(p/'Приём — доказательства проверки.zip').stat().st_size)
