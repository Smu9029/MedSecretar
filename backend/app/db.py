import os

from sqlalchemy import JSON, DateTime, Integer, String, Text, create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from .models import utc_now


class Base(DeclarativeBase):
    pass


class Encounter(Base):
    __tablename__ = "encounters"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default=text("1"), nullable=False)
    extraction_mode: Mapped[str] = mapped_column(String(20), default="legacy", server_default=text("'legacy'"), nullable=False)
    extraction_model: Mapped[str | None] = mapped_column(String(200), nullable=True)
    extraction_warning: Mapped[str | None] = mapped_column(Text, nullable=True)
    transcript: Mapped[str] = mapped_column(Text, nullable=False)
    speaker_roles: Mapped[dict] = mapped_column(JSON, default=dict, server_default=text("'{}'"), nullable=False)
    draft: Mapped[dict] = mapped_column(JSON, nullable=False)
    confirmed: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="draft", nullable=False)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    confirmed_at: Mapped[object | None] = mapped_column(DateTime(timezone=True), nullable=True)


DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./medsecretar.db")
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def init_db() -> None:
    with engine.begin() as connection:
        Base.metadata.create_all(connection)
        # Additive migration for existing SQLite and PostgreSQL installations.
        if "speaker_roles" not in {column["name"] for column in inspect(connection).get_columns("encounters")}:
            connection.execute(text("ALTER TABLE encounters ADD COLUMN speaker_roles JSON NOT NULL DEFAULT '{}'"))

        columns = {column["name"] for column in inspect(connection).get_columns("encounters")}
        for name, definition in {
            "version": "INTEGER NOT NULL DEFAULT 1",
            "extraction_mode": "VARCHAR(20) NOT NULL DEFAULT 'legacy'",
            "extraction_model": "VARCHAR(200)",
            "extraction_warning": "TEXT",
        }.items():
            if name not in columns:
                connection.execute(text(f"ALTER TABLE encounters ADD COLUMN {name} {definition}"))
