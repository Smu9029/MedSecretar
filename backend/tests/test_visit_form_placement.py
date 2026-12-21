"""Small, sequential checks of field identity and actual printed placement."""
import copy

import pymupdf
import pytest

from app.workspace import form_filling as forms


def inputs(*, birth="2012-07-23", name="Орлова Алиса Павловна", provisional=False):
    patient = {"name": name, "birth_date": birth, "provisional": provisional}
    profile = {"doctor_name": "Врач Тестов", "clinic_name": "Клиника Альфа"}
    values = {
        "complaints": "Боль в горле",
        "history": "Анамнез тестовый",
        "allergies": "Аллергия на пыльцу",
        "research": "Результат тестовый",
        "medications": "Лекарство тестовое",
    }
    visit = {
        "date": "2026-12-03T09:30:00+00:00", "input_version": 2,
        "transcript": [],
        "card": {key: {"value": value, "status": "confirmed"} for key, value in values.items()},
    }
    return visit, patient, profile


# Field IDs here pin the intended first writing line, not a sibling line
# with the same title. The empty expected slots must not receive any value.
PLACEMENT = [
    ("079-2025", {
        "auto_p0_133_430": "Клиника Альфа",
        "auto_p0_703_603": "Орлова Алиса Павловна",
        "auto_p0_339_664": "23",
        "auto_p0_402_664": "07",
        "auto_p0_549_665": "2012",
        "auto_p1_423_136": "Аллергия на пыльцу",
    }),
    ("070-2025", {"auto_p0_122_393": "Клиника Альфа", "auto_p0_549_661": "Орлова Алиса Павловна", "cur_p0_195_486": "23",
        "auto_p0_324_681": "июля", "cur_p0_322_487": "12"}),
    ("057-2025", {"auto_p0_132_448": "Клиника Альфа", "auto_p0_540_794": "Орлова Алиса Павловна", "auto_p0_270_839": "23", "auto_p0_325_839": "07", "auto_p0_450_839": "2012"}),
    ("072-2025", {"auto_p0_131_418": "Клиника Альфа", "auto_p0_548_654": "Орлова Алиса Павловна", "cur_p0_195_483": "23",
        "auto_p0_322_675": "июля", "cur_p0_305_483": "2012", "auto_p1_181_126": "Боль в горле",
        "auto_p1_106_195": "Анамнез тестовый", "cur_p1_169_190": "Результат тестовый"}),
    ("076-2025", {"cur_p0_95_298": "Клиника Альфа", "auto_p0_538_666": "Орлова Алиса Павловна", "cur_p0_196_491": "23",
        "auto_p0_324_686": "июля", "cur_p0_322_491": "12", "auto_p1_181_129": "Боль в горле",
        "auto_p1_106_198": "Анамнез тестовый", "auto_p1_106_287": "Аллергия на пыльцу",
        "cur_p1_169_370": "Результат тестовый"}),
    ("025-2025", {"auto_p0_108_402": "Клиника Альфа", "auto_p1_188_977": "Боль в горле", "auto_p1_372_1046": "Анамнез тестовый",
        "cur_p0_393_437": "Орлова Алиса Павловна", "cur_p0_185_452": "23", "cur_p0_214_452": "июля",
        "auto_p0_416_632": "2012", "cur_p1_450_616": "Аллергия на пыльцу"}),
    ("025-1-2025", {"auto_p0_99_339": "Клиника Альфа", "cur_p0_176_422": "23", "auto_p0_288_590": "июля", "cur_p0_291_422": "2012"}),
    ("088-2022", {"auto_p0_110_376": "Клиника Альфа", "auto_p1_110_661": "Орлова Алиса Павловна",
        "manual_p1_2342_3366":"23", "manual_p1_2516_3366":"июля", "manual_p1_3267_3366":"2012",
        "auto_p6_110_1356":"Анамнез тестовый", "auto_p9_110_462":"Боль в горле"}),
    ("legacy-027", {"auto_p0_70_87":"Клиника Альфа", "auto_p0_1110_75":"Анамнез тестовый", "auto_p0_193_469": "Орлова Алиса Павловна", "auto_p0_187_569": "23.07.2012"}),
    ("legacy-026", {"auto_p0_142_848": "Орлова Алиса Павловна", "auto_p0_88_192": "Клиника Альфа",
        "auto_p0_290_919": "23.07.2012"}),
]


@pytest.mark.parametrize("form_id,expected", PLACEMENT)
def test_exact_fields_on_real_forms(form_id, expected):
    template = forms.template(form_id)
    values, proposals, provenance = forms.seed_visit_draft(template, *inputs())
    assert values == expected
    expected_review = {
        "025-1-2025": {"cur_p0_127_407":"Орлова", "auto_p0_428_570":"Алиса", "auto_p0_852_572":"Павловна"},
        "088-2022": {"manual_p1_711_3596":"14"},
        "legacy-026": {"auto_p11_342_564":"Боль в горле"},
    }
    assert {k:p["value"] for k,p in proposals.items()} == expected_review.get(form_id, {})
    assert set(provenance) == set(expected)
    assert all(not forms.is_protected(f) for f in template["fields"] if f["id"] in values)


# Curated regions, independent of metadata: organization, identity, date boxes,
# allergy line on page 2; first complaint/history writing lines; birth date.
PRINT_REGIONS = {
    "079-2025": [
        (0, "Клиника Альфа", (.105, .24, .43, .255)),
        (0, "Орлова Алиса Павловна", (.585, .34, .91, .359)),
        (0, "23", (.282, .378, .318, .396)),
        (0, "07", (.335, .378, .448, .396)),
        (0, "2012", (.457, .378, .494, .396)),
        (1, "Аллергия на пыльцу", (.31, .05, .80, .10)),
    ],
    "070-2025": [(0, "июля", (.265, .391, .35, .405)), (0, "12", (.375, .391, .4, .405))],
    "072-2025": [
        (0, "2012", (.35, .388, .383, .401)),
        (1, "Боль в горле", (.13, .055, .54, .078)),
        (1, "Анамнез тестовый", (.085, .103, .32, .116)),
        (1, "Результат тестовый", (.19, .145, .40, .158)),
    ],
    "076-2025": [
        (0, "12", (.375, .395, .4, .409)),
        (1, "Анамнез тестовый", (.085, .105, .31, .12)),
        (1, "Аллергия на пыльцу", (.083, .159, .25, .174)),
        (1, "Результат тестовый", (.19, .294, .4, .308)),
    ],
    "025-2025": [
        (0, "Орлова Алиса Павловна", (.45, .346, .67, .363)),
        (1, "Аллергия на пыльцу", (.52, .496, .73, .513)),
        (1, "Боль в горле", (.13, .56, .56, .59)),
        (1, "Анамнез тестовый", (.29, .60, .66, .635)),
    ],
    "088-2022": [(0, "Клиника Альфа", (.09, .207, .35, .223)),
                 (1, "Орлова Алиса Павловна", (.09, .375, .5, .395))],
    "025-1-2025": [(0, "2012", (.240, .476, .274, .491))],
    "legacy-026": [
        (0, "Орлова Алиса Павловна", (.11, .486, .5, .505)),
        (0, "23.07.2012", (.24, .529, .52, .548)),
    ],
    "legacy-027": [
        (0, "Орлова Алиса Павловна", (.112, .37, .42, .393)),
        (0, "23.07.2012", (.11, .457, .47, .477)),
    ],
}


@pytest.mark.parametrize("form_id,regions", PRINT_REGIONS.items())
def test_exported_values_land_in_expected_regions(form_id, regions):
    template = forms.template(form_id)
    values, _, _ = forms.seed_visit_draft(template, *inputs())
    blob = forms.render({"template": template, "values": values, "reviewed": True})
    with pymupdf.open(stream=blob, filetype="pdf") as pdf:
        for page_no, text, limits in regions:
            page = pdf[page_no]
            # Regional assertion prevents a duplicated or adjacent value counting as correct.
            wanted = [r for r in page.search_for(text) if (
                limits[0] <= (r.x0+r.x1)/2/page.rect.width <= limits[2]
                and limits[1] <= (r.y0+r.y1)/2/page.rect.height <= limits[3]
            )]
            assert len(wanted) == 1, (form_id, text, page.search_for(text), page.rect)
            field_id = next(k for k, v in values.items() if v == text)
            field = next(f for f in template["fields"] if f["id"] == field_id)
            assert field["page"] == page_no
            allowed = forms.field_rect(field, page)
            hit = wanted[0]
            if field_id in template["paper_metrics"]:
                # PDF span boxes include the entire font em, even for digits;
                # use the actual text baseline rather than invisible padding.
                baseline, size = template["paper_metrics"][field_id][:2]
                source_span = next(s for b in page.get_text("dict",flags=0)["blocks"]
                                   for l in b["lines"] for s in l["spans"]
                                   if s["text"]==text and abs(s["origin"][0]-allowed.x0)<.1)
                assert abs(source_span["origin"][1]-baseline)<.02
                assert abs(source_span["size"]-size)<.02
                assert hit.x0 >= allowed.x0-.05 and hit.x1 <= allowed.x1+.1
            else:
                assert hit in pymupdf.Rect(allowed.x0-1, allowed.y0-1, allowed.x1+1, allowed.y1+1)


@pytest.mark.parametrize("birth,expected", [
    ("2020-02-29", ("29", "02", "2020")),
    ("2011-01-08", ("08", "01", "2011")),
    ("", (None, None, None)),
])
def test_date_parts_do_not_switch_places(birth, expected):
    draft, _, _ = forms.seed_visit_draft(forms.template("079-2025"), *inputs(birth=birth))
    assert tuple(draft.get(k) for k in ("auto_p0_339_664", "auto_p0_402_664", "auto_p0_549_665")) == expected


@pytest.mark.parametrize("status,autosaved,shown_as_review", [
    ("confirmed", True, False),
    ("manual", False, True),
    ("conflict", False, False),
    ("mock", False, False),
])
def test_review_status_controls_allergy_field_only(status, autosaved, shown_as_review):
    visit, patient, profile = inputs()
    visit["card"]["allergies"]["status"] = status
    values, proposals, _ = forms.seed_visit_draft(forms.template("079-2025"), visit, patient, profile)
    field = "auto_p1_423_136"
    assert (field in values) == autosaved
    assert (field in proposals) == shown_as_review
    assert "Аллергия на пыльцу" not in {v for key, v in values.items() if key != field}


@pytest.mark.parametrize("speaker,text,expected", [
    ("Пациент", "Болит горло.", "боль в горле"),
    ("Пациент", "Болит горло. Кашля нет.", "боль в горле"),
    ("Пациент", "Кашля нет.", None),
    ("Врач", "У вас болит горло?", None),
    ("Врач", "Болит горло.", None),
    ("Неизвестно", "Болит горло.", "боль в горле"),
])
def test_speech_is_not_autocommitted_or_put_in_continuation(speaker, text, expected):
    visit, patient, profile = inputs(birth="")
    visit["card"] = {}
    visit["transcript"] = [{"speaker": speaker, "text": text}]
    values, proposals, _ = forms.seed_visit_draft(forms.template("072-2025"), visit, patient, profile)
    assert values == {"auto_p0_548_654": patient["name"], "auto_p0_131_418": profile["clinic_name"]}
    expected_key = "auto_p1_181_126"
    assert set(proposals) == ({expected_key} if expected else set())
    if expected:
        assert proposals[expected_key]["value"] == expected
        assert proposals[expected_key]["input_version"] == visit["input_version"]


def test_provisional_name_is_not_auto_printed():
    values, proposals, _ = forms.seed_visit_draft(
        forms.template("079-2025"), *inputs(name="Новый пациент", provisional=True))
    assert "auto_p0_703_603" not in values and "auto_p0_703_603" not in proposals


def test_long_full_name_is_never_clipped_or_carried_to_an_unverified_line():
    name = " ".join(["Длиннофамильная"] * 12)
    filled, pending, _ = forms.seed_visit_draft(forms.template("079-2025"), *inputs(name=name))
    field_id = "auto_p0_703_603"
    assert field_id not in filled
    assert pending[field_id]["value"] == name
    assert name not in filled.values()


def test_wrong_person_or_signature_caption_is_not_used():
    source = copy.deepcopy(forms.template("079-2025"))
    named = next(f for f in source["fields"] if f["id"] == "auto_p0_703_603")
    named.update(label="Фамилия, имя, отчество представителя", semantic_key="")
    birth = next(f for f in source["fields"] if f["id"] == "auto_p0_339_664")
    birth.update(label="День рождения матери", semantic_key="")
    values, pending, _ = forms.seed_visit_draft(source, *inputs())
    assert named["id"] not in values and named["id"] not in pending
    assert birth["id"] not in values and birth["id"] not in pending
    assert all(not forms.is_protected(f) for f in source["fields"] if f["id"] in values)


def test_explicit_patient_reports_are_verbatim_and_not_committed_to_vaccine_or_sibling_fields():
    visit, patient, profile = inputs()
    visit["card"] = {}
    visit["transcript"] = [
        {"speaker":"Врач", "text":"У меня аллергия на пыль."},
        {"speaker":"Пациент", "text":"У мамы аллергия на шерсть. У меня аллергия на кошек? У меня аллергия на пыльцу."},
        {"speaker":"Пациент", "text":"Раньше я лечилась в стационаре. Возможно результат анализа положительный."},
    ]
    values, proposals, _ = forms.seed_visit_draft(forms.template("076-2025"),visit,patient,profile)
    assert "auto_p1_106_287" not in values
    assert {k:p["value"] for k,p in proposals.items()} == {
        "auto_p1_106_287":"У меня аллергия на пыльцу",
        "auto_p1_106_198":"Раньше я лечилась в стационаре",
    }
