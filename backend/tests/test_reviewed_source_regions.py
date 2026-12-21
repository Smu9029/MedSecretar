"""Regression cases identified by looking at the printed 070/у, not by counting map entries."""
import copy
import pymupdf as fitz
from app.workspace import form_filling as ff
from app.workspace import visit_form_fill as vf
def test_070_signer_names_do_not_consume_or_populate_signature_boxes():
    t=ff.template('070-2025');field={i['id']:i for i in t['fields']};pp=t['pages'][0]
    for name,sg in [('manual_p0_treating_name','cur_p0_365_1072'),('manual_p0_department_name','cur_p0_242_1099'),('manual_p0_commission_name','cur_p0_302_1141')]:
        n=field[name];sig=field[sg];assert n['kind']=='text' and not ff.is_protected(n) and ff.is_protected(sig)
        assert vf.field_key(n) is None # no guessing of the identity of signatories from the conversation
        assert n['box']['x']+n['box']['width']<sig['box']['x']
        assert n['box']['width']>.25
def test_070_manual_options_and_independent_seasons():
    t=ff.template('070-2025');fields={i['id']:i for i in t['fields']}
    options={'choice_p0_sex_1','choice_p0_sex_2','choice_p0_therapy_1','choice_p0_therapy_2'}|{f'choice_p0_season{k}_1' for k in range(1,5)}
    for key in options:assert fields[key]['kind']=='underline' and vf.field_key(fields[key]) is None
    assert len(set(f'choice_p0_season{k}_1'.rsplit('_',1)[0] for k in range(1,5)))==4

def test_resort_forms_have_manually_selected_results_and_separate_signer_names():
    for code in ('072-2025','076-2025'):
        f={x['id']:x for x in ff.template(code)['fields']}
        for key,count in [('p0_sex',2),('p1_therapy',2),('p1_outcome',4),('p1_flare',2)]:
            for i in range(1,count+1):
                e=f[f'choice_{key}_{i}']
                assert e['kind']=='underline' and vf.field_key(e) is None
        for name in ('department','treating','chief'):
            e=f['manual_p1_'+name+'_name'];assert e['kind']=='text' and vf.field_key(e) is None
    f={x['id']:x for x in ff.template('079-2025')['fields']}
    for k in ('auto_p1_101_1010','auto_p1_100_1170'):
        assert not ff.is_protected(f[k]) and vf.field_key(f[k]) is None

def test_selected_address_lines_have_all_their_printed_width_and_no_neighbor_collision():
    cases = [
       ('legacy-082','auto_p0_538_575',(99.5,487.3),'Учебный корпус, вторая строка адреса, строение двадцать два'),
       ('research-20261114-oncology-ea325dfe','auto_p0_344_534',(171.9,289.2),'Учебный городок у реки'),
    ]
    for doc,fid,(left,right),value in cases:
        t=ff.template(doc);e=next(i for i in t['fields'] if i['id']==fid)
        assert fid in t['paper_metrics'] and not ff.is_protected(e)
        d=fitz.open(stream=ff.render({'template':t,'reviewed':True,'values':{fid:value}}),filetype='pdf')
        page=d[0];B=ff.field_rect(e,page)
        assert abs(B.x0-left)<.02 and abs(B.x1-right)<.02
        words=page.get_text('words');assert ' '.join(w[4] for w in words)==value
        assert min(w[0] for w in words)>=B.x0-.1 and max(w[2] for w in words)<=B.x1+.1
