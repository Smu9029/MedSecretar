"""Workspace storage in the shared PostgreSQL database or a local SQLite file."""

import sqlite3
from contextlib import closing, contextmanager
from threading import RLock

from psycopg.rows import dict_row
from sqlalchemy.orm import Session

from .. import db as medical_db


LOCK = RLock()
SCHEMA_LOCK = 1835361392
TABLES = {
    "users": "id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL",
    "sessions": """
        token TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id), expires DOUBLE PRECISION NOT NULL,
        created DOUBLE PRECISION NOT NULL DEFAULT 0, last_seen DOUBLE PRECISION NOT NULL DEFAULT 0,
        agent TEXT NOT NULL DEFAULT ''
    """,
    "patients": """
        id TEXT PRIMARY KEY, name TEXT NOT NULL, birth_date TEXT, note TEXT NOT NULL,
        demo INTEGER NOT NULL, created TEXT NOT NULL
    """,
    "encounters": """
        id TEXT PRIMARY KEY, patient_id TEXT REFERENCES patients(id) ON DELETE CASCADE,
        title TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL, scenario_id TEXT,
        transcript TEXT NOT NULL, input_version INTEGER NOT NULL, card TEXT NOT NULL,
        analysis TEXT, notes TEXT NOT NULL, created TEXT NOT NULL
    """,
    "attachments": """
        id TEXT PRIMARY KEY, encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE,
        name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, source TEXT NOT NULL, created TEXT NOT NULL
    """,
    "jobs": """
        id TEXT PRIMARY KEY, encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE,
        input_version INTEGER NOT NULL, scenario_id TEXT, status TEXT NOT NULL,
        created_at DOUBLE PRECISION NOT NULL, result TEXT, error TEXT
    """,
    "documents": """
        id TEXT PRIMARY KEY, encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE,
        type TEXT NOT NULL, title TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL,
        snapshot TEXT NOT NULL, created TEXT NOT NULL
    """,
    "settings": "key TEXT PRIMARY KEY, value TEXT NOT NULL",
    "audit": "id TEXT PRIMARY KEY, date TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL",
    "patient_flags": """
        patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
        archived INTEGER NOT NULL DEFAULT 0, tracked INTEGER NOT NULL DEFAULT 0
    """,
    "encounter_patient_drafts": "patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE",
    "account_security": """
        user_id TEXT PRIMARY KEY REFERENCES users(id), idle_minutes INTEGER NOT NULL DEFAULT 30,
        recovery TEXT NOT NULL DEFAULT '[]', totp_secret TEXT NOT NULL DEFAULT '',
        pending_secret TEXT NOT NULL DEFAULT '', pending_expires DOUBLE PRECISION NOT NULL DEFAULT 0,
        last_counter BIGINT NOT NULL DEFAULT -1
    """,
    "preferences": "user_id TEXT PRIMARY KEY REFERENCES users(id), value TEXT NOT NULL",
    "proposal_decisions": """
        id TEXT PRIMARY KEY, encounter_id TEXT REFERENCES encounters(id) ON DELETE CASCADE,
        status TEXT NOT NULL, document_id TEXT REFERENCES documents(id) ON DELETE SET NULL, updated TEXT NOT NULL
    """,
    "form_drafts": """
        id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id), form_id TEXT NOT NULL,
        version INTEGER NOT NULL, payload TEXT NOT NULL, updated TEXT NOT NULL
    """,
    "medical_history": "workspace_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE, record_id INTEGER PRIMARY KEY",
    "medical_links": """
        workspace_id TEXT PRIMARY KEY REFERENCES encounters(id) ON DELETE CASCADE,
        record_id INTEGER NOT NULL, input_version INTEGER NOT NULL
    """,
    "asr_preferences": "user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, profile_id TEXT NOT NULL",
    "asr_runs": """
        encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, request_id TEXT NOT NULL,
        input_version INTEGER NOT NULL, fingerprint TEXT NOT NULL, started DOUBLE PRECISION NOT NULL,
        result TEXT, review TEXT, PRIMARY KEY(encounter_id, user_id, request_id)
    """,
}


class PostgresWorkspace:
    def __init__(self, connection):
        self.connection = connection
        self.driver = connection.connection.driver_connection

    def execute(self, query, parameters=()):
        return self.driver.cursor(row_factory=dict_row).execute(query.replace("?", "%s"), parameters)

    def executemany(self, query, parameters):
        with self.driver.cursor() as cursor:
            cursor.executemany(query.replace("?", "%s"), parameters)


def medical_session(workspace_connection):
    if isinstance(workspace_connection, PostgresWorkspace):
        connection = workspace_connection.connection.execution_options(schema_translate_map={None: "public"})
        return Session(bind=connection, join_transaction_mode="rollback_only", expire_on_commit=False)
    return medical_db.SessionLocal()


@contextmanager
def connect(path, *, initialize=False):
    if medical_db.engine.dialect.name == "postgresql":
        with medical_db.engine.begin() as connection:
            connection.exec_driver_sql(f"SELECT pg_advisory_xact_lock({SCHEMA_LOCK})")
            if initialize:
                connection.exec_driver_sql("CREATE SCHEMA IF NOT EXISTS priem")
            connection.exec_driver_sql("SET LOCAL search_path TO priem")
            yield PostgresWorkspace(connection)
        return

    with LOCK, closing(sqlite3.connect(path, timeout=10)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        if initialize:
            connection.execute("PRAGMA journal_mode=WAL")
        with connection:
            connection.execute("BEGIN IMMEDIATE")
            yield connection


def create_tables(connection):
    for name, definition in TABLES.items():
        connection.execute(f"CREATE TABLE IF NOT EXISTS {name} ({definition})")
    connection.execute("CREATE INDEX IF NOT EXISTS asr_runs_started ON asr_runs(started) WHERE review IS NULL")
    columns = {column[0] for column in connection.execute("SELECT * FROM sessions WHERE 1=0").description}
    for name, definition in {
        "created": "DOUBLE PRECISION NOT NULL DEFAULT 0",
        "last_seen": "DOUBLE PRECISION NOT NULL DEFAULT 0",
        "agent": "TEXT NOT NULL DEFAULT ''",
    }.items():
        if name not in columns:
            connection.execute(f"ALTER TABLE sessions ADD COLUMN {name} {definition}")


def copy_tables(source, target, *, available=TABLES, include_sessions=True):
    for name in TABLES:
        if name not in available or (name == "sessions" and not include_sessions):
            continue
        rows = source.execute(f"SELECT * FROM {name}")
        source_columns = {column[0] for column in rows.description}
        target_columns = [column[0] for column in target.execute(f"SELECT * FROM {name} WHERE 1=0").description]
        if source_columns.difference(target_columns):
            raise RuntimeError(f"Неизвестные столбцы в таблице {name}. Проверьте версию базы.")
        columns = [column for column in target_columns if column in source_columns]
        placeholders = ",".join("?" for _ in columns)
        insert = f"INSERT INTO {name} ({','.join(columns)}) VALUES ({placeholders})"
        while batch := rows.fetchmany(500):
            target.executemany(insert, [tuple(row[column] for column in columns) for row in batch])


def migrate_legacy(connection, path):
    if not isinstance(connection, PostgresWorkspace) or not path.is_file():
        return
    connection.execute("CREATE TABLE IF NOT EXISTS workspace_migrations (name TEXT PRIMARY KEY)")
    if connection.execute("SELECT 1 FROM workspace_migrations WHERE name='from_sqlite'").fetchone():
        return
    require_empty_workspace(connection)
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as source:
        source.row_factory = sqlite3.Row
        source.execute("BEGIN")
        available = {row["name"] for row in source.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {"users", "patients", "encounters"}.issubset(available):
            raise RuntimeError("В priem.sqlite3 отсутствуют основные таблицы рабочего места.")
        copy_tables(source, connection, available=available)
    connection.execute("INSERT INTO workspace_migrations (name) VALUES ('from_sqlite')")


def require_empty_workspace(connection):
    if any(connection.execute(f"SELECT 1 FROM {name} LIMIT 1").fetchone() for name in TABLES):
        raise RuntimeError("Перенос priem.sqlite3 требует пустой схемы priem в PostgreSQL.")


def export_snapshot(connection, path):
    with closing(sqlite3.connect(path)) as output:
        output.execute("PRAGMA foreign_keys=ON")
        with output:
            create_tables(output)
            copy_tables(connection, output, include_sessions=False)
