import os

from sqlalchemy import JSON, DateTime, Integer, String, Text, create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from .models import utc_now


class Base(DeclarativeBase):
    pass


class Encounter(Base):
    __tablename__ = "encounters"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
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
