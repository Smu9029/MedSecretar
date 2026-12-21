"""A new layout must not discard a filled or manually re-laid-out draft."""
import copy

import pytest
import pymupdf
from fastapi import HTTPException

from app.workspace import form_filling as filling


def scenario(monkeypatch, form_id="072-2025"):
    baseline=filling.template(form_id,baseline=True)
    name=next(f for f in baseline["fields"] if f["id"]=="auto_p0_548_654")
    complaints=next(f for f in baseline["fields"] if f["id"]=="auto_p1_181_126")
    changed=copy.deepcopy(baseline["fields"])
    next(f for f in changed if f["id"]==name["id"]).update(label="ФИО пациента",semantic_key="patient.full_name")
    next(f for f in changed if f["id"]==complaints["id"]).update(label="Жалобы",semantic_key="complaints")
    monkeypatch.setattr(filling,"curated_layout",lambda key:
        {"pdf_sha256":baseline["pdf_sha256"],"revision":2,"fields":changed} if key==form_id else None)
    return baseline,name["id"],complaints["id"]


def test_preview_upgrades_original_visit_layout_without_mutating_content(monkeypatch):
    prior,name,complaints=scenario(monkeypatch)
    original={"encounter_id":"v","template":prior,"reviewed":False,"values":{name:"Тестовый Пациент"},
        "proposals":{complaints:{"field_id":complaints,"value":"боль в горле"}},
        "provenance":{name:{"source":"visit_record"}}}
    before=copy.deepcopy(original)
    projected=filling.refresh_unedited_visit_layout(original)
    assert original==before
    assert projected["values"]==original["values"]
    assert projected["proposals"]==original["proposals"]
    assert projected["provenance"]==original["provenance"]
    assert projected["template"]["layout_revision"]==2
    assert projected["template"]["coverage"]=="curated"


@pytest.mark.parametrize("reason",["custom","reviewed","removed_value","foreign_pdf"])
def test_preview_does_not_upgrade_if_it_could_move_or_lose_saved_data(monkeypatch,reason):
    prior,name,_=scenario(monkeypatch)
    original={"encounter_id":"v","template":copy.deepcopy(prior),"reviewed":False,"values":{name:"Тестовый Пациент"},"proposals":{}}
    if reason=="custom":
        original["template"]["fields"][0]["label"]="Пользовательская разметка"
    elif reason=="reviewed":
        original["reviewed"]=True
    elif reason=="removed_value":
        original["values"]["old_removed"]="Не потерять"
    else:
        original["template"]["pdf_sha256"]="0"*64
    assert filling.refresh_unedited_visit_layout(original) is original

def test_printed_choices_are_exclusive_and_export_an_underline():
    t=filling.template("research-20261114-infection-5f18747d")
    a,b=[f for f in t["fields"] if f["kind"]=="underline"]
    with pytest.raises(HTTPException):
        filling.validate_values(t["fields"],{a["id"]:True,b["id"]:True})
    blob=filling.render({"template":t,"values":{a["id"]:True,b["id"]:False},"reviewed":True})
    with pymupdf.open(stream=blob,filetype="pdf") as pdf:
        page=pdf[a["page"]]
        rules=page.get_drawings()
        assert len(rules)==1
        rect=filling.field_rect(a,page)
        assert abs(rules[0]["rect"].x0-rect.x0)<.1
        assert abs(rules[0]["rect"].x1-rect.x1)<.1
        assert rect.y0<=rules[0]["rect"].y0<=rect.y1
