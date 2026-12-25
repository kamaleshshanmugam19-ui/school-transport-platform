import logging
import re
from collections.abc import Generator
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

logger = logging.getLogger("app.database")

settings = get_settings()
db_url = settings.normalized_database_url
_engine_init_error: str | None = None


def _redact_secrets(text_value: str, secret: str | None = None) -> str:
    """Removes embedded credentials/passwords from URLs and exception messages."""
    redacted = re.sub(
        r"://([^:@/\s]+):([^@/\s]+)@",
        r"://\1:***@",
        text_value,
    )
    if secret:
        redacted = redacted.replace(secret, "***")
    return redacted


def _build_engine() -> Engine:
    global _engine_init_error
    if not db_url:
        _engine_init_error = (
            "DATABASE_URL is empty. Paste your Render PostgreSQL Internal Database URL."
        )
        logger.warning(_engine_init_error)
        return create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
        )

    engine_kwargs: dict[str, Any] = {"pool_pre_ping": True}
    if db_url.startswith("sqlite"):
        engine_kwargs["connect_args"] = {"check_same_thread": False}
    else:
        engine_kwargs["pool_size"] = 5
        engine_kwargs["max_overflow"] = 10

    try:
        return create_engine(db_url, **engine_kwargs)
    except Exception as exc:
        _engine_init_error = f"Invalid DATABASE_URL: {_redact_secrets(str(exc))}"
        logger.warning(_engine_init_error)
        return create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
        )


engine = _build_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Declarative SQLAlchemy base class for transport ORM models."""


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency providing a scoped SQLAlchemy database session."""
    if _engine_init_error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=_engine_init_error,
        )
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def create_tables() -> None:
    """Creates database tables for all registered SQLAlchemy models."""
    if _engine_init_error:
        return
    import app.models  # noqa: F401  # Ensure all model classes are registered

    Base.metadata.create_all(bind=engine)


def get_database_status() -> tuple[bool, str | None]:
    """Checks database reachability and returns (connected, safe_diagnostic_message)."""
    if _engine_init_error:
        return False, _engine_init_error
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True, None
    except Exception as exc:
        raw_pw = getattr(engine.url, "password", None)
        safe_msg = _redact_secrets(str(exc), raw_pw)
        if (
            settings.ENVIRONMENT.lower() == "production"
            and ("localhost" in db_url or "127.0.0.1" in db_url)
        ):
            safe_msg = (
                f"{safe_msg} (Production DATABASE_URL cannot use localhost; "
                "paste your Render PostgreSQL Internal Database URL.)"
            )
        logger.warning("PostgreSQL health probe failed: %s", safe_msg)
        return False, safe_msg


def check_database_connection() -> bool:
    """Checks database reachability for health probes."""
    connected, _ = get_database_status()
    return connected
