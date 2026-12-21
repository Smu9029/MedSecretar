"""Catalog-wide isolation and fit checks, with explicit semantic tests in test_visit_form_placement."""
import pymupdf
import pytest

from app.workspace import form_filling as forms
from test_visit_form_placement import inputs


@pytest.mark.parametrize("form_id", [f["id"] for f in forms.form_library.catalog()])
def test_catalog_on_six_independent_visits(form_id):
    template = forms.template(form_id)
    fields = {f["id"]: f for f in template["fields"]}
    first = inputs()
    visits = [
        first,
        inputs(name="Жуков Роман Ильич", birth="2020-02-29"),
        inputs(name="Новый пациент", birth="", provisional=True),
        inputs(name="Петрова Лидия Романовна", birth="1988-09-11"),
        inputs(name=" ".join(["Длиннофамильная"] * 12)),
        inputs(name="Белова Вера Львовна", birth="2021-02-29"),
    ]
    # Stage conflicting clinical facts, unconfirmed card text and physician questions.
    visits[2][0]["card"] = {}
    visits[2][0]["transcript"] = [{"speaker":"Врач", "text":"Болит горло?"}]
    visits[3][0]["card"]["history"] = {"status":"manual","value":"Сведения для проверки"}
    visits[3][0]["card"]["complaints"] = {"status":"conflict","value":"Спорное значение"}
    visits[4][0]["card"]["research"] = {"status":"confirmed", "value":" ".join(["Исследование"] * 55)}
    visits[5][0]["card"] = {}
    visits[5][0]["transcript"] = [{"speaker":"Пациент", "text":"Болит горло. Кашля нет."}]

    original = forms.seed_visit_draft(template, *first)
    with pymupdf.open() as scratch:
        pages = [scratch.new_page(width=p["width"], height=p["height"]).number for p in template["pages"]]
        for num in pages:
            scratch[num].insert_font(fontname="priem", fontfile=str(forms.PAPER_FONT))
        for visit, patient, profile in visits:
            values, proposals, provenance = forms.seed_visit_draft(template, visit, patient, profile)
            subset = {**values, **{k: p["value"] for k, p in proposals.items()}}
            assert set(values).isdisjoint(proposals)
            assert set(provenance) == set(values)
            forms.validate_values(template["fields"], subset)
            for identity, value in values.items():
                field = fields[identity]
                assert not forms.is_protected(field)
                metric = template["paper_metrics"].get(identity)
                assert forms.place_form_text(scratch[field["page"]],field,value,metric=metric,stroke=forms.paper_stroke(metric)), (form_id, field["label"], value)
                if provenance[identity]["source"] == "visit_confirmed":
                    group = provenance[identity].get("line_group")
                    if group:
                        value = " ".join(v for i,v in values.items() if provenance[i].get("line_group") == group)
                    assert value in {item["value"] for item in visit["card"].values() if item["status"] == "confirmed"}
            for identity, proposal in proposals.items():
                assert not forms.is_protected(fields[identity]) and proposal["evidence"]
                assert proposal["input_version"] == visit["input_version"]
            if patient["provisional"]:
                assert set(subset.values()) <= {profile["clinic_name"], profile["doctor_name"], "03.12.2026", "2026-12-03"}
            if patient["name"] != first[1]["name"]:
                assert first[1]["name"] not in subset.values()
            assert "Спорное значение" not in subset.values()
            assert "Сведения для проверки" not in values.values()
            if patient["birth_date"] == "2021-02-29":
                assert not {"29","02","2021","21","29.02.2021","февраля"}.intersection(subset.values())
            if patient["birth_date"] == "1988-09-11" and form_id in {"070-2025","076-2025"}:
                assert "88" not in subset.values() and "1988" not in subset.values()
    assert forms.seed_visit_draft(template, *first) == original
