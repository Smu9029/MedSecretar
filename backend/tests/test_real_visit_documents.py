"""Visit-to-export regression scenarios against the original library PDF forms."""
import pymupdf
import pytest
from fastapi.testclient import TestClient

from app.integrated import app
from app.workspace import form_filling as ff

PREFIX = "/workspace/api"
CASES = [
    ("070-2025", "Панина Вера Дмитриевна", "1985-10-22",
     "Нужна справка для получения путёвки. Адрес изменился, подтвержу его отдельно.",
     {"auto_p0_549_661": "Панина Вера Дмитриевна"}, {}, (), (),
     (0, .45, .376, .93, .395)),
    ("057-2025", "Миронов Антон Вадимович", "1982-11-07",
     "Прошу подготовить направление. Место приёма уточняем, старый полис не используйте.",
     {"auto_p0_540_794": "Миронов Антон Вадимович", "auto_p0_270_839": "07",
      "auto_p0_325_839": "11", "auto_p0_450_839": "1982"}, {}, (),
     ("auto_p0_123_816",), (0, .45, .456, .95, .479)),
    ("072-2025", "Корнеева Ирина Сергеевна", "1976-01-29",
     "Принесла документы для санаторной карты. Кашля нет. Болит горло.",
     {"auto_p0_548_654": "Корнеева Ирина Сергеевна",
      "auto_p1_181_126": "Першение, дискомфорт при глотании"},
     {"complaints": ("Першение, дискомфорт при глотании", "confirmed")}, (),
     ("auto_p0_544_1318", "auto_p1_106_149"), (0, .45, .371, .94, .393)),
    ("076-2025", "Громов Илья Павлович", "2016-02-29",
     "Кашля нет. Болит горло второй день. Сведения об аллергии пока уточняем.",
     {"auto_p0_538_666": "Громов Илья Павлович"}, {},
     (("auto_p1_181_129", "боль в горле"),),
     ("auto_p0_544_1349", "auto_p1_106_152"), (0, .44, .378, .93, .401)),
    ("079-2025", "Тихонова Ева Андреевна", "2014-04-18",
     "Для летнего лагеря нужна справка. В карточке указана аллергия на белок яйца.",
     {"auto_p0_703_603": "Тихонова Ева Андреевна", "auto_p0_339_664": "18",
      "auto_p0_402_664": "04", "auto_p0_549_665": "2014",
      "auto_p1_423_136": "Аллергия на белок яйца"},
     {"allergies": ("Аллергия на белок яйца", "confirmed")}, (),
     ("auto_p0_132_634",), (0, .58, .339, .92, .361)),
]


def take(response, expected=200):
    assert response.status_code == expected, response.text
    return response.json()


@pytest.mark.parametrize("case", CASES, ids=[c[0] for c in CASES])
def test_visit_to_actual_pdf(case):
    form, name, birthday, speech, expected_values, card, uncertain, excluded, name_zone = case
    with TestClient(app) as client:
        client.headers.update({"X-Requested-With": "priem"})
        take(client.post(PREFIX + "/auth/login", json={"username": "doctor", "password": "PriemDemo2026!"}))
        patient = take(client.post(PREFIX + "/patients", json={"name": name, "birth_date": birthday}))
        visit = take(client.post(PREFIX + "/encounters", json={"patient_id": patient["id"]}))
        route = PREFIX + "/encounters/" + visit["id"]
        visit = take(client.put(route + "/transcript", json={
            "expected_version": visit["input_version"],
            "segments": [{"speaker": "Пациент", "text": speech}],
        }))
        if card:
            visit = take(client.put(route + "/card", json={
                "card": {key: {"value": value, "status": status} for key, (value, status) in card.items()},
            }))
        draft = take(client.post(PREFIX + f"/library/{form}/drafts", params={
            "encounter_id": visit["id"], "expected_input_version": visit["input_version"],
        }))
        assert all(draft["values"].get(k) == v for k, v in expected_values.items())
        assert all(k not in draft["values"] and k not in draft["proposals"] for k in excluded)
        assert set(draft["proposals"]) == {key for key, _ in uncertain}
        fields = {field["id"]: field for field in draft["template"]["fields"]}
        assert not any(ff.is_protected(fields[k]) for k in draft["values"])
        assert not any(token in fields[k]["label"].lower() for k in draft["values"]
                       for token in ("диагноз", "омс", "подпись", "снилс"))
        doc = PREFIX + "/form-drafts/" + draft["id"]
        assert client.get(doc + "/pdf").status_code == 409
        for key, expected in uncertain:
            assert key not in draft["values"]
            assert draft["proposals"][key]["value"] == expected
            assert "кашля нет" not in " ".join(draft["proposals"][key]["evidence"]).lower()
            draft = take(client.post(doc + "/accept", json={
                "field_ids": [key], "expected_version": draft["version"],
            }))
            assert draft["values"][key] == expected
        approved = take(client.put(doc, json={
            "expected_version": draft["version"], "fields": draft["template"]["fields"],
            "values": draft["values"], "layout_reviewed": True, "reviewed": True,
        }))
        assert approved["reviewed"]
        response = client.get(doc + "/pdf")
        assert response.status_code == 200 and response.content.startswith(b"%PDF-")
        with pymupdf.open(stream=response.content, filetype="pdf") as pdf:
            for key, value in [*expected_values.items(), *uncertain]:
                field = fields[key]
                page = pdf[field["page"]]
                rect = ff.field_rect(field, page)
                # A search rectangle includes the font's full ascender and descender,
                # even for digits. Check that the actual writing baseline is in the box.
                hits = page.search_for(value)
                assert any(rect.x0 - 1 <= hit.x0 and hit.x1 <= rect.x1 + 1
                           and rect.y0 - 2 <= hit.y0 and hit.y1 <= rect.y1 + 2
                           for hit in hits), (form, key, value)
                if key in approved.get("print_metrics", {}):
                    baseline = approved["print_metrics"][key][0]
                    origins = [char[2] for run in page.get_texttrace() for char in run["chars"]]
                    assert any(rect.x0 - .05 <= x <= rect.x1 and abs(y - baseline) < .02
                               for x, y in origins), (form, key, baseline)
            page_no, x1, y1, x2, y2 = name_zone
            page = pdf[page_no]
            hits = page.search_for(name)
            assert len(hits) == 1
            x, y = ((hits[0].x0+hits[0].x1)/2/page.rect.width,
                    (hits[0].y0+hits[0].y1)/2/page.rect.height)
            assert x1 <= x <= x2 and y1 <= y <= y2
            exported = "\n".join(page.get_text() for page in pdf)
            assert "Кашля нет" not in exported
