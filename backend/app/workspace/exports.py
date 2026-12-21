import re
from datetime import date
from io import BytesIO
from uuid import uuid4
from xml.sax.saxutils import escape
from docx import Document
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.opc.packuri import PackURI
from docx.opc.part import Part
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import qn
from docx.shared import Pt, Cm
from lxml.etree import tostring
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

from .paper_font import PAPER_FONT, PAPER_FONT_NAME

TITLES = {'protocol':'Протокол приёма','referral':'Направление на исследование','attendance':'Справка о посещении'}
FIELD_LABELS = {'complaints':'Жалобы','duration':'Длительность симптомов','history':'Анамнез','allergies':'Аллергии','medications':'Лекарства','research':'Результаты исследований','temperature':'Температура'}
EN_LABELS = {'complaints':'Complaints','duration':'Symptom duration','history':'Medical history','allergies':'Allergies','medications':'Medication','research':'Test results','temperature':'Temperature'}
EN_TITLES = {'protocol':'Consultation record','referral':'Test referral','attendance':'Attendance confirmation'}

def display_date(value):
    try:
        return date.fromisoformat(value[:10]).strftime('%d.%m.%Y')
    except (TypeError, ValueError):
        return value or '—'


def document_notes(value):
    # Preserve the contents of legacy clinical blocks in immutable snapshots.
    return re.sub(r'\n{3,}', '\n\n', re.sub(r'\[/?MedSecretar\]', '', value)).strip()


def sections(snapshot):
    en = snapshot.get('language') == 'en'
    p = snapshot['patient']; profile = snapshot['profile']; fields = snapshot['fields']
    rows = [('Patient' if en else 'Пациент',p['name']),('Date of birth' if en else 'Дата рождения',display_date(p.get('birth_date'))),('Visit date' if en else 'Дата приёма',display_date(snapshot['date'])),('Doctor' if en else 'Врач',profile.get('doctor_name') or '—'),('Clinic' if en else 'Клиника',profile.get('clinic_name') or '—')]
    for key,ru,eng in [('specialty','Специальность','Specialty'),('position','Должность','Position'),('clinic_address','Адрес клиники','Clinic address')]:
        if profile.get(key):rows.append((eng if en else ru,profile[key]))
    if snapshot['type'] == 'protocol':
        for key,label in (EN_LABELS if en else FIELD_LABELS).items(): rows.append((label,fields.get(key,{}).get('value') or ('Not specified' if en else 'Не указано')))
    elif snapshot['type'] == 'referral':
        rows += [('Requested test' if en else 'Исследование',snapshot.get('study') or '—'),('Reason' if en else 'Основание',snapshot.get('reason') or '—')]
    else:
        rows += [('Statement' if en else 'Содержание',snapshot.get('statement') or ('The patient attended the consultation on the date above.' if en else 'Пациент посетил приём в указанную дату.'))]
    if profile.get('signature_text'):rows.append(('Signature line' if en else 'Строка подписи',profile['signature_text']))
    if snapshot.get('notes'): rows.append(('Doctor’s notes' if en else 'Заметки врача',document_notes(snapshot['notes'])))
    return rows

def embed_docx_font(doc):
    font_table = doc.part.part_related_by(RT.FONT_TABLE)
    fonts = parse_xml(font_table.blob)
    key = uuid4()
    data = PAPER_FONT.read_bytes()
    # Word's obfuscated font format XORs the first 32 bytes with the reversed key.
    prefix = bytes(value ^ byte for value, byte in zip(data[:32], key.bytes[::-1] * 2))
    font_part = Part(
        PackURI(f"/word/fonts/{key}.odttf"),
        "application/vnd.openxmlformats-officedocument.obfuscatedFont",
        prefix + data[32:],
    )
    font = OxmlElement("w:font")
    font.set(qn("w:name"), PAPER_FONT_NAME)
    regular = OxmlElement("w:embedRegular")
    regular.set(qn("r:id"), font_table.relate_to(font_part, RT.FONT))
    regular.set(qn("w:fontKey"), "{" + str(key).upper() + "}")
    font.append(regular)
    fonts.append(font)
    font_table._blob = tostring(fonts)
    doc.settings.element.insert_element_before(OxmlElement("w:embedTrueTypeFonts"), "w:defaultTabStop")


def render_docx(snapshot):
    en=snapshot.get('language')=='en'; doc=Document()
    sec=doc.sections[0]; sec.top_margin=Cm(2); sec.bottom_margin=Cm(2); sec.left_margin=Cm(2.2);sec.right_margin=Cm(2.2)
    for name in ("Normal", "Title", "Subtitle", "Footer"):
        style = doc.styles[name]
        style.font.name = PAPER_FONT_NAME
        fonts = style.element.rPr.rFonts
        for attribute in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme"):
            fonts.attrib.pop(qn("w:" + attribute), None)
        fonts.set(qn("w:eastAsia"), PAPER_FONT_NAME)
        fonts.set(qn("w:cs"), PAPER_FONT_NAME)
    doc.styles["Normal"].font.size = Pt(11)
    embed_docx_font(doc)
    doc.add_paragraph('EDUCATIONAL SAMPLE · NOT AN OFFICIAL DOCUMENT' if en else 'УЧЕБНЫЙ ОБРАЗЕЦ · НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ','Subtitle')
    doc.add_heading((EN_TITLES if en else TITLES)[snapshot['type']],0)
    for label,value in sections(snapshot):
        p=doc.add_paragraph();p.add_run(label+': ').bold=True;p.add_run(str(value))
    doc.add_paragraph('Signature: ____________________' if en else 'Подпись: ____________________')
    doc.sections[0].footer.paragraphs[0].text='Приём · '+snapshot['version_label']
    out=BytesIO();doc.save(out);return out.getvalue()

def register_font():
    if 'Priem' in pdfmetrics.getRegisteredFontNames():return
    pdfmetrics.registerFont(TTFont("Priem", str(PAPER_FONT)))

def render_pdf(snapshot):
    register_font();en=snapshot.get('language')=='en';out=BytesIO()
    styles=getSampleStyleSheet();styles.add(ParagraphStyle(name='PBody',fontName='Priem',fontSize=10,leading=15,spaceAfter=12,textColor=colors.HexColor('#302f2d')))
    styles.add(ParagraphStyle(name='PTitle',fontName='Priem',fontSize=20,leading=26,spaceAfter=24))
    styles.add(ParagraphStyle(name='PNote',fontName='Priem',fontSize=8,leading=12,spaceAfter=20,textColor=colors.HexColor('#77716a')))
    title=(EN_TITLES if en else TITLES)[snapshot['type']]
    flow=[Paragraph('EDUCATIONAL SAMPLE · NOT AN OFFICIAL DOCUMENT' if en else 'УЧЕБНЫЙ ОБРАЗЕЦ · НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ',styles['PNote']),Paragraph(title,styles['PTitle'])]
    for label,value in sections(snapshot):
        flow.append(Paragraph(escape(label)+':<br/>'+escape(str(value)).replace('\n','<br/>'),styles['PBody']))
    flow += [Spacer(1,20),Paragraph('Signature: ____________________' if en else 'Подпись: ____________________',styles['PBody'])]
    def footer(canvas,document):
        canvas.setFont('Priem',8);canvas.setFillColor(colors.HexColor('#77716a'));canvas.drawString(44,28,'Приём · '+snapshot['version_label']);canvas.drawRightString(document.pagesize[0]-44,28,str(document.page))
    SimpleDocTemplate(out,title=title,author='Приём',leftMargin=44,rightMargin=44,topMargin=44,bottomMargin=48).build(flow,onFirstPage=footer,onLaterPages=footer)
    return out.getvalue()
