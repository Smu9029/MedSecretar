"""Synthetic visit -> field bindings -> review -> PDF, with no external services."""
from copy import deepcopy

import pymupdf
import pytest
from fastapi import HTTPException

from app.workspace import form_filling as forms
from app.workspace.visit_bindings import CATALOG_FIELDS, SIGNER_FIELDS, WRITING_LINES
from test_form_studio import client, visit_fixture, save
from test_visit_form_placement import inputs


def test_catalog_bindings_exist_and_lines_are_ordered():
    for form in set(CATALOG_FIELDS) | set(SIGNER_FIELDS) | set(WRITING_LINES):
        fields = {f["id"]: f for f in forms.template(form)["fields"] if not forms.is_protected(f)}
        for mapping in [CATALOG_FIELDS.get(form, {}), *SIGNER_FIELDS.get(form, {}).values()]:
            assert mapping.keys() <= fields.keys(), form
        for group in WRITING_LINES.get(form, []):
            assert all(fields[i]["kind"] == "text" for i in group)
            rows = [(fields[i]["page"], fields[i]["box"]["y"]) for i in group]
            assert rows == sorted(set(rows))


def test_088_snils_and_birth_are_only_for_the_patient():
    visit, patient, profile = inputs()
    patient["document_details"] = {"sex":"female", "snils":"123-456-789 01"}
    t = forms.template("088-2022")
    values, pending, _ = forms.seed_visit_draft(t, visit, patient, profile)
    segments = ["manual_p2_978_6383","manual_p2_1346_6383","manual_p2_1824_6383","manual_p2_2184_6383"]
    assert [pending[i]["value"] for i in segments] == ["123","456","789","01"]
    assert not set(segments).intersection(values)
    assert pending["manual_p1_3054_4075"]["value"] is True
    assert not any(f["page"] == 3 and f["id"] in values.keys() | pending.keys() for f in t["fields"])
    with pytest.raises(HTTPException):
        forms.validate_values(t["fields"], {"manual_p1_3054_4075":True,"manual_p1_785_4075":True})
    modified = deepcopy(t)
    next(f for f in modified["fields"] if f["id"] == segments[0])["label"] = "Представитель"
    assert segments[0] not in forms.seed_visit_draft(modified,visit,patient,profile)[1]


@pytest.mark.parametrize("form", SIGNER_FIELDS)
def test_role_required_and_person_sections_disjoint(form):
    args = inputs()
    t = forms.template(form)
    roles = SIGNER_FIELDS[form]
    ids = set().union(*roles.values())
    a,b,_ = forms.seed_visit_draft(t,*args)
    assert not ids.intersection(a.keys() | b.keys())
    for role, mapping in roles.items():
        a,b,_ = forms.seed_visit_draft(t,*args, signer=role)
        assert not ids.intersection(a)
        assert ids.intersection(b) == {i for i,k in mapping.items() if k != "patient.address"}


def test_signer_is_versioned_and_cannot_reassign_completed_fields(client):
    _,v = visit_fixture(client)
    draft = client.post("/workspace/api/library/kalmykia-consent/drafts",
        params={"encounter_id":v["id"], "expected_input_version":v["input_version"]}).json()
    path = "/workspace/api/form-drafts/"+draft["id"]
    def choose(version,role):
        return client.post(path+"/refresh-visit",params={"expected_version":version,"signer":role})
    selected = choose(draft["version"],"representative").json()
    assert selected["signer"] == "representative"
    assert choose(draft["version"],"patient").status_code == 409
    filled = client.post(path+"/accept",json={"expected_version":selected["version"],
        "field_ids":list(selected["proposals"])}).json()
    assert "Петров Тест" in filled["values"].values()
    assert choose(filled["version"],"patient").status_code == 409


def test_paragraph_fit_round_trip_and_refresh_preserves_manual_continuation(client):
    path,v = visit_fixture(client)
    text = " ".join(["Значимый симптом"] * 15)
    def change(value):
        assert client.put(path+"/card",json={"card":{"complaints":{"status":"confirmed","value":value}}}).is_success
    change(text)
    draft = client.post("/workspace/api/library/088-2022/drafts",
        params={"encounter_id":v["id"],"expected_input_version":v["input_version"]}).json()
    group = WRITING_LINES["088-2022"][1]
    chunks = [draft["values"][i] for i in group if i in draft["values"]]
    assert len(chunks) > 1 and " ".join(chunks) == text
    with pymupdf.open(stream=forms.render(draft,preview=True),filetype="pdf") as out:
        assert out[9].get_text().count("Значимый") == 15
    values = {**draft["values"],group[1]:"Правка врача"}
    assert save(client,draft,values=values).is_success
    change("Другая запись")
    refreshed = client.post("/workspace/api/form-drafts/"+draft["id"]+"/refresh-visit").json()
    assert all(refreshed["values"].get(i)==values.get(i) for i in group)


def test_combined_summary_requires_review_and_excludes_conflicts():
    visit,p,d = inputs()
    visit["card"]["history"]["status"] = "conflict"
    visit["transcript"] = [{"speaker":"Пациент","text":"Температура 38. Принимаю цетиризин вечером."}]
    del visit["card"]["medications"]
    a,b,_ = forms.seed_visit_draft(forms.template("local-us-557n"),visit,p,d)
    assert "s_p0_06" not in a
    text=b["s_p0_06"]["value"]
    assert "Температура: 38" in text and "цетиризин" in text and "Анамнез" not in text


def test_oversize_source_is_preserved_but_cannot_be_accepted(client):
    path,v = visit_fixture(client)
    text="исследование " * 120
    client.put(path+"/card",json={"card":{"research":{"status":"confirmed","value":text}}}).raise_for_status()
    draft=client.post("/workspace/api/library/path-referral-014/drafts",
        params={"encounter_id":v["id"],"expected_input_version":v["input_version"]}).json()
    item=draft["proposals"]["m_p0_021"]
    assert item["requires_shortening"] and item["source_text"] == text.strip()
    assert client.post("/workspace/api/form-drafts/"+draft["id"]+"/accept",
        json={"expected_version":draft["version"],"field_ids":["m_p0_021"]}).status_code==422


def test_snils_review_and_change_are_atomic(client):
    _,v = visit_fixture(client)
    patient = v["patient"]
    def change(digits):
        client.put("/workspace/api/patients/"+patient["id"],json={
            "name":patient["name"],"birth_date":patient["birth_date"],"document_details":{"snils":digits}
        }).raise_for_status()
    change("00000000000")
    draft=client.post("/workspace/api/library/088-2022/drafts",
        params={"encounter_id":v["id"],"expected_input_version":v["input_version"]}).json()
    path="/workspace/api/form-drafts/"+draft["id"]
    key="manual_p2_978_6383"
    group=draft["proposals"][key]["review_group"]
    def decide(d,action):
        r=client.post(path+"/"+action,json={"expected_version":d["version"],"field_ids":[key]})
        r.raise_for_status()
        return r.json()
    accepted=decide(draft,"accept")
    assert "".join(accepted["values"][i] for i in group)=="00000000000"
    change("00000000001")
    refreshed=client.post(path+"/refresh-visit").json()
    assert not set(group).intersection(refreshed["values"])
    assert "".join(refreshed["proposals"][i]["value"] for i in group)=="00000000001"
    rejected=decide(refreshed,"reject")
    assert not set(group).intersection(rejected["proposals"])


def test_age_boundary_and_unverified_episodes():
    for birthday, target in [("2021-12-04","auto_p2_282_450"), ("2021-12-03","auto_p2_282_1260"), ("2008-12-03",None)]:
        a,b,_=forms.seed_visit_draft(forms.template("research-20261114-child-check-05762b88"),*inputs(birth=birthday))
        assert {k for k,v in a.items() if v=="Боль в горле"} == ({target} if target else set())
    a,b,_=forms.seed_visit_draft(forms.template("legacy-026"),*inputs())
    assert "Боль в горле" not in a.values()
    assert b["auto_p11_342_564"]["value"]=="Боль в горле"


def test_allergy_mention_does_not_imply_medication_use():
    v,_,_=inputs()
    v["card"]={}
    v["transcript"]=[{"speaker":"Пациент","text":"У меня аллергия на ибупрофен."}]
    report=forms.visit_form_fill.pending_clinical(v)
    assert "allergies" in report and "medications" not in report


@pytest.mark.parametrize("form", [k for k,m in CATALOG_FIELDS.items() if "patient.oms" in m.values()])
def test_narrow_lab_policy_number_survives_pdf_export(form):
    v,p,d=inputs()
    digits="0123456789012345"
    p["document_details"]={"oms":digits}
    t=forms.template(form)
    _,b,_=forms.seed_visit_draft(t,v,p,d)
    key=next(i for i,s in CATALOG_FIELDS[form].items() if s=="patient.oms")
    assert b[key]["value"]==digits and not b[key]["requires_shortening"]
    field=next(f for f in t["fields"] if f["id"]==key)
    draft=dict(template=t,values={key:digits},reviewed=True,encounter_id="test",print_metrics=t["paper_metrics"])
    with pymupdf.open(stream=forms.render(draft),filetype="pdf") as out:
        page=out[0]
        hit,=page.search_for(digits)
        rect=forms.field_rect(field,page)
        assert hit.x0>=rect.x0-.05 and hit.x1<=rect.x1+.05
