from fastapi.testclient import TestClient
from app.integrated import app


def authenticated():
    client = TestClient(app)
    client.headers.update({"X-Requested-With": "priem"})
    return client


def login(client):
    assert client.post("/workspace/api/auth/login", json={"username": "doctor", "password": "PriemDemo2026!"}).status_code == 200


def visit(client, speaker="Пациент"):
    patient = client.post("/workspace/api/patients", json={"name": "Проверка интеграции", "birth_date": "1995-03-12"}).json()
    record = client.post("/workspace/api/encounters", json={"patient_id": patient["id"]}).json()
    return client.put(f"/workspace/api/encounters/{record['id']}/transcript", json={"expected_version": record["input_version"], "segments": [{"speaker": speaker, "text": "Третий день болит горло. Температура около 38. Принимал парацетамол."}]}).json()


def test_authentication_and_csrf_for_both_apis():
    with authenticated() as client:
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/encounters").status_code == 401
        assert client.get("/workspace/api/patients").status_code == 401
        login(client)
        assert client.get("/api/encounters").status_code == 200
        assert client.post("/api/speakers/analyze", json={"transcript": "Пациент: кашель"}, headers={"X-Requested-With": ""}).status_code == 403
        assert client.post("/workspace/api/patients", json={"name": "test"}, headers={"Origin": "https://other.example"}).status_code == 403


def test_main_record_to_card_and_pdf(monkeypatch):
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    with authenticated() as client:
        login(client)
        encounter = visit(client)
        base = f"/workspace/api/encounters/{encounter['id']}"
        link = client.post(base + "/medical", json={"expected_input_version": encounter["input_version"]}).json()
        record = link["record"]
        assert record["extraction_mode"] == "rules" and record["draft"]["complaints"]
        assert client.post(base + "/medical", json={"expected_input_version": encounter["input_version"]}).json()["record"]["id"] == record["id"]
        apply = {"expected_version": record["version"], "expected_input_version": encounter["input_version"], "card_fingerprint": link["card_fingerprint"]}
        assert client.post(base + "/medical/apply", json=apply).status_code == 409
        confirmed = client.post(f"/api/encounters/{record['id']}/confirm", json={"expected_version": record["version"]}).json()
        assert confirmed["status"] == "confirmed"
        apply["expected_version"] = confirmed["version"]
        result = client.post(base + "/medical/apply", json=apply)
        assert result.status_code == 200, result.text
        card = result.json()
        assert "боль в горле" in card["card"]["complaints"]["value"]
        assert "38" in card["card"]["temperature"]["value"]
        assert card["card"]["temperature"]["status"] == "confirmed"
        assert "[MedSecretar]" not in card["notes"]
        assert card["card"]["complaints"]["status"] == "confirmed"
        document = client.post(base + "/documents", json={"type": "protocol", "language": "ru"}).json()
        assert client.post(f"/workspace/api/documents/{document['id']}/review").status_code == 200
        for extension, signature in [("pdf", b"%PDF-"), ("docx", b"PK")]:
            response = client.get(f"/workspace/api/documents/{document['id']}/export/{extension}")
            assert response.status_code == 200 and response.content.startswith(signature)
            if extension == "pdf":
                import pymupdf
                with pymupdf.open(stream=response.content, filetype="pdf") as pdf:
                    text = "".join(page.get_text() for page in pdf)
                    assert "38" in text
                    assert "MedSecretar" not in text
                    assert "12.03.1995" in text
            else:
                from io import BytesIO
                from docx import Document
                text = "\n".join(p.text for p in Document(BytesIO(response.content)).paragraphs)
                assert "38" in text and "MedSecretar" not in text
                assert "12.03.1995" in text
        assert client.post(base + "/medical/apply", json=apply).status_code == 409


def test_stale_transcript_cannot_be_applied(monkeypatch):
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    with authenticated() as client:
        login(client)
        encounter = visit(client)
        base = f"/workspace/api/encounters/{encounter['id']}"
        link = client.post(base + "/medical", json={"expected_input_version": encounter["input_version"]}).json()
        record = link["record"]
        confirmed = client.post(f"/api/encounters/{record['id']}/confirm", json={"expected_version": record["version"]}).json()
        updated = client.put(base + "/transcript", json={"expected_version": encounter["input_version"], "segments": [{"speaker": "Пациент", "text": "Теперь кашель"}]}).json()
        assert client.get(base + "/medical").json()["stale"] is True
        assert client.post(base + "/medical/apply", json={"expected_version": confirmed["version"], "expected_input_version": updated["input_version"], "card_fingerprint": link["card_fingerprint"]}).status_code == 409
        assert client.post(base + "/medical", json={"expected_input_version": encounter["input_version"]}).status_code == 409


def test_unreviewed_roles_and_stale_versions_are_rejected(monkeypatch):
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    with authenticated() as client:
        login(client)
        encounter = visit(client, speaker="Говорящий 1")
        record = client.post(f"/workspace/api/encounters/{encounter['id']}/medical", json={"expected_input_version": encounter["input_version"]}).json()["record"]
        path = f"/api/encounters/{record['id']}"
        assert client.post(path + "/confirm", json={"expected_version": record["version"]}).status_code == 409
        roles = record["speaker_roles"]
        roles["Говорящий 1"].update(role="patient", confirmed=True, origin="manual")
        saved = client.put(path + "/draft", json={"expected_version": record["version"], "draft": record["draft"], "speaker_roles": roles}).json()
        assert client.put(path + "/draft", json={"expected_version": record["version"], "draft": record["draft"]}).status_code == 409
        assert client.post(path + "/confirm", json={"expected_version": saved["version"]}).status_code == 200


def test_library_and_account():
    with authenticated() as client:
        login(client)
        assert client.get("/workspace/api/preferences").status_code == 200
        assert client.get("/workspace/api/auth/security").status_code == 200
        catalog = client.get("/workspace/api/library").json()
        forms = catalog["forms"] if isinstance(catalog, dict) else catalog
        assert forms
        form = forms[0]["id"]
        result = client.get(f"/workspace/api/library/{form}/file")
        assert result.status_code == 200 and result.content.startswith(b"%PDF-")
        assert client.get(f"/workspace/api/library/{form}/template").status_code == 200


def test_system_and_manual_appearance_preferences_persist():
    with authenticated() as client:
        login(client)
        path = "/workspace/api/preferences"
        original = client.get(path).json()
        for appearance in ["system", "night", "ivory", "stone"]:
            payload = {**original, "appearance": appearance, "reduced_motion": True}
            response = client.put(path, json=payload)
            assert response.status_code == 200, response.text
            saved = client.get(path).json()
            assert saved["appearance"] == appearance
            assert saved["reduced_motion"] is True
            assert saved["start_page"] == original["start_page"]
        assert client.put(path, json={**original, "appearance": "unknown"}).status_code == 422
        assert client.put(path, json=original).status_code == 200


def test_speaker_label_alone_is_not_medical_evidence():
    from app.extraction import verified
    from app.models import Draft, Fact
    from app.main import validate_fact_sources
    from fastapi import HTTPException
    import pytest
    transcript = "Пациент: Три дня болит горло."
    fake = Draft(temperature=[Fact(value="38", source="Пациент")])
    assert verified(fake, transcript).temperature == []
    with pytest.raises(HTTPException):
        validate_fact_sources(fake, transcript, Draft())


def test_combined_backup_contains_engine_and_restores(monkeypatch, tmp_path):
    import io
    import zipfile
    import json
    import subprocess
    import sys
    import sqlite3
    from pathlib import Path
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    with authenticated() as client:
        login(client)
        encounter = visit(client)
        record = client.post(f"/workspace/api/encounters/{encounter['id']}/medical", json={"expected_input_version": encounter["input_version"]}).json()["record"]
        response = client.get("/workspace/api/backup")
        assert response.status_code == 200
        with zipfile.ZipFile(io.BytesIO(response.content)) as bundle:
            assert any(item["id"] == record["id"] for item in json.loads(bundle.read("medical-records.json")))
        archive = tmp_path / "backup.zip"
        archive.write_bytes(response.content)
        destination = tmp_path / "restored"
        script = Path(__file__).resolve().parents[2] / "scripts" / "restore.py"
        result = subprocess.run([sys.executable, str(script), str(archive), str(destination)], capture_output=True, text=True)
        assert result.returncode == 0, result.stderr
        with sqlite3.connect(destination / "medsecretar.db") as db:
            assert db.execute("SELECT id FROM encounters WHERE id=?", (record["id"],)).fetchone()


def test_deleting_patient_removes_linked_medical_records(monkeypatch):
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    with authenticated() as client:
        login(client)
        encounter = visit(client)
        record = client.post(f"/workspace/api/encounters/{encounter['id']}/medical", json={"expected_input_version": encounter["input_version"]}).json()["record"]
        assert client.delete(f"/workspace/api/patients/{encounter['patient_id']}").status_code == 200
        assert client.get(f"/api/encounters/{record['id']}").status_code == 404


def test_every_bundled_form_and_original_is_available():
    with authenticated() as client:
        login(client)
        forms = client.get("/workspace/api/library").json()
        if isinstance(forms, dict):
            forms = forms["forms"]
        from pathlib import Path
        import json
        root = Path(__file__).resolve().parents[1]
        original = set(json.loads((root / "app/workspace/form_catalog_meta.json").read_text()))
        additions = {row["id"] for row in json.loads((root / "scripts/medical_supplement.json").read_text())}
        assert len(original) == 56 and additions and not original & additions
        assert {form["id"] for form in forms} == original | additions and len(forms) == len(original) + len(additions)
        for form in forms:
            prefix = f"/workspace/api/library/{form['id']}"
            pdf = client.get(prefix + "/file")
            assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-"), form["id"]
            assert client.get(prefix + "/original").status_code == 200, form["id"]
            assert client.get(prefix + "/preview").status_code == 200, form["id"]
            assert client.get(prefix + "/template").status_code == 200, form["id"]


def test_patient_archive_watchlist_preserve_history_and_restore():
    with authenticated() as client:
        login(client)
        encounter = visit(client)
        patient_id = encounter['patient_id']
        base = f'/workspace/api/patients/{patient_id}'
        tracked = client.patch(base + '/flags', json={'tracked': True})
        assert tracked.status_code == 200
        assert tracked.json()['tracked'] == 1
        archived = client.patch(base + '/flags', json={'archived': True}).json()
        assert archived['archived'] == 1 and archived['tracked'] == 1
        detail = client.get(f"/workspace/api/encounters/{encounter['id']}")
        assert detail.status_code == 200
        assert detail.json()['patient']['archived'] == 1
        assert detail.json()['transcript'] == encounter['transcript']
        # Editing personal details must not reset either flag.
        client.put(base, json={'name': 'Обновлённое имя', 'note': 'Сохранённая история'})
        patient = next(p for p in client.get('/workspace/api/patients').json() if p['id'] == patient_id)
        assert patient['archived'] == patient['tracked'] == 1
        assert patient['encounters_count'] == 1
        restored = client.patch(base + '/flags', json={'archived': False, 'tracked': False}).json()
        assert restored['archived'] == restored['tracked'] == 0
        assert client.delete(base).status_code == 200
        assert client.get(f"/workspace/api/encounters/{encounter['id']}").status_code == 404
        assert client.patch(base + '/flags', json={'tracked': True}).status_code == 404


def test_live_preview_is_versioned_read_only_and_abstains_on_negations(monkeypatch):
    # Live preview must never call an optional slow language model.
    monkeypatch.setenv("OLLAMA_MODEL","must-not-be-called")
    with authenticated() as client:
        login(client)
        encounter=visit(client,speaker="Неизвестно")
        base=f"/workspace/api/encounters/{encounter['id']}"
        original=client.get(base).json()
        preview=client.post(base+"/medical/preview",json={"expected_input_version":encounter["input_version"]})
        assert preview.status_code==200,preview.text
        result=preview.json()
        assert result["mode"]=="rules" and result["record"] is None
        assert result["preview"]["complaints"] and result["preview"]["medications"]
        assert result["preview"]["medications"][0]["speaker"]=="unknown"
        assert client.get(base).json()==original
        assert client.get(base+"/medical").json()["record"] is None
        updated=client.put(base+"/transcript",json={"expected_version":encounter["input_version"],"segments":[{"speaker":"Пациент","text":"Не принимаю парацетамол. Кашля нет. Есть ли температура?"}]}).json()
        assert client.post(base+"/medical/preview",json={"expected_input_version":encounter["input_version"]}).status_code==409
        result=client.post(base+"/medical/preview",json={"expected_input_version":updated["input_version"]}).json()
        assert not any(result["preview"].values())


def test_new_visit_creates_patient_and_visit_together():
    with authenticated() as client:
        login(client)
        payload = {"title": " Первичный приём ", "patient": {"name": " Новый пациент ", "birth_date": "1987-04-23", "note": "Важные сведения"}}
        result = client.post("/workspace/api/encounters", json=payload)
        assert result.status_code == 200, result.text
        encounter = result.json()
        assert encounter["title"] == "Первичный приём"
        assert encounter["patient"]["name"] == "Новый пациент"
        assert encounter["patient"]["birth_date"] == "1987-04-23"
        assert encounter["patient"]["note"] == "Важные сведения"
        assert encounter["transcript"] == []
        assert client.delete(f"/workspace/api/patients/{encounter['patient_id']}").status_code == 200


def test_new_visit_updates_existing_patient_without_duplicate():
    with authenticated() as client:
        login(client)
        patient = client.post("/workspace/api/patients", json={"name": "Старое имя"}).json()
        before = len(client.get("/workspace/api/patients").json())
        result = client.post("/workspace/api/encounters", json={"patient_id": patient["id"], "patient": {"name": "Исправленное имя", "birth_date": "1990-12-03", "note": "Обновлено"}})
        assert result.status_code == 200, result.text
        assert result.json()["patient_id"] == patient["id"]
        assert result.json()["patient"]["name"] == "Исправленное имя"
        assert len(client.get("/workspace/api/patients").json()) == before
        assert client.delete(f"/workspace/api/patients/{patient['id']}").status_code == 200


def test_invalid_new_visit_does_not_create_or_modify_patient():
    with authenticated() as client:
        login(client)
        patient = client.post("/workspace/api/patients", json={"name": "Без изменений"}).json()
        before = client.get("/workspace/api/patients").json()
        for body in [
            {},
            {"patient": {"name": " "}},
            {"patient": {"name": "Ошибка", "birth_date": "1995-02-30"}},
            {"title": " ", "patient_id": patient["id"], "patient": {"name": "Не сохранять"}},
            {"patient_id": "missing-id", "patient": {"name": "Не создавать"}},
        ]:
            assert client.post("/workspace/api/encounters", json=body).status_code in (404, 422)
        assert client.get("/workspace/api/patients").json() == before
        assert client.delete(f"/workspace/api/patients/{patient['id']}").status_code == 200


def test_direct_visit_opens_without_patient_and_can_be_named_later():
    with authenticated() as client:
        login(client)
        patients_before = client.get('/workspace/api/patients').json()
        result = client.post('/workspace/api/encounters', json={'new_patient': True})
        assert result.status_code == 200, result.text
        encounter = result.json()
        assert encounter['patient']['provisional'] is True
        assert encounter['title'] == 'Новый приём'
        assert encounter['status'] == 'draft' and encounter['transcript'] == []
        assert client.get('/workspace/api/patients').json() == patients_before
        base = f"/workspace/api/encounters/{encounter['id']}"
        spoken = [{'speaker': 'Пациент', 'text': 'Болит голова'}]
        assert client.put(base + '/transcript', json={'expected_version': 1, 'segments': spoken}).status_code == 200
        saved = client.put('/workspace/api/patients/' + encounter['patient_id'], json={'name': 'Имя после записи', 'birth_date': '1987-04-23', 'note': 'Важное'}).json()
        assert saved['provisional'] is False
        detail = client.get(base).json()
        assert detail['patient']['name'] == 'Имя после записи'
        assert detail['transcript'][0]['text'] == 'Болит голова'
        assert any(p['id'] == saved['id'] for p in client.get('/workspace/api/patients').json())
        assert client.delete('/workspace/api/patients/' + saved['id']).status_code == 200


def test_rename_visit_updates_only_its_title():
    with authenticated() as client:
        assert client.put('/workspace/api/encounters/missing/title', json={'title': 'Контроль'}).status_code == 401
        login(client)
        encounter = client.post('/workspace/api/encounters', json={'new_patient': True}).json()
        base = f"/workspace/api/encounters/{encounter['id']}"
        transcript = [{'speaker': 'Врач', 'text': 'Что вас беспокоит?'}]
        saved = client.put(base + '/transcript', json={'expected_version': 1, 'segments': transcript}).json()

        rename = client.put(base + '/title', json={'title': '  Контрольный приём  '})
        assert rename.json() == {'title': 'Контрольный приём'}
        assert client.put(base + '/title', json={'title': '  '}).status_code == 422
        assert client.put('/workspace/api/encounters/missing/title', json={'title': 'Контроль'}).status_code == 404
        assert client.get(base).json() == {**saved, 'title': 'Контрольный приём'}
        visits = client.get('/workspace/api/encounters').json()
        assert next(visit for visit in visits if visit['id'] == encounter['id'])['title'] == 'Контрольный приём'
        assert client.delete(base).status_code == 200


def test_direct_visit_existing_patient_keeps_transcript_and_removes_placeholder():
    with authenticated() as client:
        login(client)
        patient = client.post('/workspace/api/patients', json={'name': 'Из картотеки'}).json()
        encounter = client.post('/workspace/api/encounters', json={'new_patient': True}).json()
        base = f"/workspace/api/encounters/{encounter['id']}"
        assert client.put(base + '/transcript', json={'expected_version': 1, 'segments': [{'speaker': 'Врач', 'text': 'Что вас беспокоит?'}]}).status_code == 200
        assert client.put(base + '/patient', json={'patient_id': 'missing'}).status_code == 404
        assert client.get(base).json()['patient_id'] == encounter['patient_id']
        assigned = client.put(base + '/patient', json={'patient_id': patient['id']})
        assert assigned.status_code == 200, assigned.text
        detail = assigned.json()
        assert detail['patient_id'] == patient['id']
        assert detail['transcript'][0]['text'] == 'Что вас беспокоит?'
        assert detail['input_version'] == 2
        from app.workspace import main as workspace
        with workspace.db() as c:
            assert c.execute('SELECT 1 FROM patients WHERE id=?', (encounter['patient_id'],)).fetchone() is None
        assert client.delete('/workspace/api/patients/' + patient['id']).status_code == 200


def test_deleting_direct_visit_cleans_only_its_provisional_patient():
    with authenticated() as client:
        login(client)
        encounter = client.post('/workspace/api/encounters', json={'new_patient': True}).json()
        assert client.delete('/workspace/api/encounters/' + encounter['id']).status_code == 200
        from app.workspace import main as workspace
        with workspace.db() as c:
            assert c.execute('SELECT 1 FROM patients WHERE id=?', (encounter['patient_id'],)).fetchone() is None
        patient = client.post('/workspace/api/patients', json={'name': 'Постоянный пациент'}).json()
        encounter = client.post('/workspace/api/encounters', json={'patient_id': patient['id']}).json()
        assert client.delete('/workspace/api/encounters/' + encounter['id']).status_code == 200
        assert any(p['id'] == patient['id'] for p in client.get('/workspace/api/patients').json())
        client.delete('/workspace/api/patients/' + patient['id'])
