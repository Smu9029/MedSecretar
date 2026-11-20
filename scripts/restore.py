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
    args = parser.parse_args()

    if args.destination.exists():
        parser.error("Destination already exists. Choose a new directory; nothing will be overwritten.")

    # ── Validate archive ──────────────────────────────────────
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

        # ── Extract ───────────────────────────────────────────
        args.destination.mkdir(parents=True, mode=0o700)
        (args.destination / "files").mkdir(mode=0o700)

        for name in z.namelist():
            path = args.destination / name
            path.write_bytes(z.read(name))
            os.chmod(path, 0o600)

    # ── Verify database integrity ─────────────────────────────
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

    # ── Restore medical records (if present) ──────────────────
    medical = args.destination / "medical-records.json"
    if medical.exists():
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
        os.environ["DATABASE_URL"] = "sqlite:///" + str((args.destination / "medsecretar.db").resolve())

        from app.db import init_db, SessionLocal, Encounter
        from app.models import EncounterView

        records = [EncounterView.model_validate(item) for item in json.loads(medical.read_text())]
        init_db()
        with SessionLocal() as session:
            for record in records:
                values = record.model_dump(mode="json")
                values["created_at"] = record.created_at
                values["confirmed_at"] = record.confirmed_at
                session.add(Encounter(**values))
            session.commit()

    # ── Done ──────────────────────────────────────────────────
    db_url = "sqlite:///" + str((args.destination / "medsecretar.db").resolve())
    print(f"✔ Restored to {args.destination.resolve()}")
    print(f"  Start with:")
    print(f"    PRIEM_DATA_DIR={shlex.quote(str(args.destination.resolve()))} \\")
    print(f"    DATABASE_URL={shlex.quote(db_url)} \\")
    print(f"    bash start.command")
    print(f"  Sign in again after restore.")


if __name__ == "__main__":
    main()
