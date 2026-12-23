"""Restore a Priem backup into a NEW directory.

Usage:
    .venv/bin/python scripts/restore.py priem-backup.zip restored-data

Stop the server before restoring.
"""
import argparse
import json
import os
import re
import shlex
import sqlite3
import sys
import zipfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(
        description="Restore a Priem backup into a NEW directory. Stop the server first.",
    )
    parser.add_argument("archive", type=Path, help="Path to the .zip backup file")
    parser.add_argument("destination", type=Path, help="Target directory (must not exist)")
    parser.add_argument("--postgres", action="store_true", help="Restore to the empty PostgreSQL database in DATABASE_URL")
    args = parser.parse_args()

    if args.destination.exists():
        parser.error("Destination already exists. Choose a new directory; nothing will be overwritten.")
    if args.postgres:
        from sqlalchemy.engine import make_url

        url = os.environ.get("DATABASE_URL", "")
        if not url or make_url(url).drivername != "postgresql+psycopg":
            parser.error("Set DATABASE_URL to a postgresql+psycopg URL before using --postgres.")

    with zipfile.ZipFile(args.archive) as z:
        if "priem.sqlite3" not in z.namelist():
            parser.error("Not a Priem backup: missing database")

        allowed = re.compile(r"(priem\.sqlite3|README\.txt|medical-records\.json|files/[0-9a-f]{32})")
        unexpected = [n for n in z.namelist() if not allowed.fullmatch(n)]
        if unexpected:
            parser.error(f"Unexpected archive paths: {unexpected[:5]}")

        total_size = sum(x.file_size for x in z.infolist())
        if total_size > 1024 * 1024 * 1024:
            parser.error("Archive exceeds 1 GB restore limit")

        args.destination.mkdir(parents=True, mode=0o700)
        (args.destination / "files").mkdir(mode=0o700)

        for name in z.namelist():
            path = args.destination / name
            path.write_bytes(z.read(name))
            os.chmod(path, 0o600)

    con = sqlite3.connect(args.destination / "priem.sqlite3")
    result = con.execute("PRAGMA integrity_check").fetchone()[0]
    if result != "ok":
        raise RuntimeError("Database integrity check failed. Do not use this restore.")

    for row in con.execute("SELECT id FROM attachments"):
        attachment = args.destination / "files" / row[0]
        if not attachment.is_file():
            raise RuntimeError(f"Missing attachment {row[0]}")

    con.execute("DELETE FROM sessions")
    con.commit()
    con.close()

    medical = args.destination / "medical-records.json"
    db_url = "sqlite:///" + str((args.destination / "medsecretar.db").resolve())
    if medical.exists() or args.postgres:
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
        if args.postgres:
            os.environ["PRIEM_DATA_DIR"] = str(args.destination.resolve())
        else:
            os.environ["DATABASE_URL"] = db_url

        from app.db import init_db, SessionLocal
        from app.models import EncounterView

        records = [EncounterView.model_validate(item) for item in json.loads(medical.read_text())] if medical.exists() else []
        init_db()
        if args.postgres:
            restore_postgres(records)
        else:
            with SessionLocal.begin() as session:
                restore_records(session, records)

    print(f"✔ Restored to {args.destination.resolve()}")
    print(f"  Start with:")
    print(f"    PRIEM_DATA_DIR={shlex.quote(str(args.destination.resolve()))} \\")
    if not args.postgres:
        print(f"    DATABASE_URL={shlex.quote(db_url)} \\")
    print(f"    bash start.command")
    print(f"  Sign in again after restore.")


def restore_records(session, records):
    from app.db import Encounter

    for record in records:
        values = record.model_dump(mode="json")
        values["created_at"] = record.created_at
        values["confirmed_at"] = record.confirmed_at
        session.add(Encounter(**values))


def restore_postgres(records):
    from app.workspace import main as workspace, storage

    with storage.connect(workspace.DB, initialize=True) as db:
        storage.create_tables(db)
        storage.require_empty_workspace(db)
        if db.execute("SELECT 1 FROM public.encounters LIMIT 1").fetchone():
            raise RuntimeError("Восстановление требует пустой базы медицинских записей PostgreSQL.")
        workspace.initialize(db)
        with storage.medical_session(db) as session:
            restore_records(session, records)
            session.flush()
        if db.execute("""
            SELECT 1 FROM medical_history AS history LEFT JOIN public.encounters AS record
                ON history.record_id=record.id WHERE record.id IS NULL LIMIT 1
        """).fetchone():
            raise RuntimeError("В архиве отсутствуют медицинские записи, связанные с приёмами.")
        if records:
            db.execute("""
                SELECT setval(pg_get_serial_sequence('public.encounters', 'id'), max(id))
                FROM public.encounters
            """)


if __name__ == "__main__":
    main()
