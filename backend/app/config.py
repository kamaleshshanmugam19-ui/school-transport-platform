from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment configuration loaded from .env and host env vars."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "School Transport Operations & ETA API"
    APP_VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"

    DATABASE_URL: str = (
        "postgresql+psycopg2://postgres:postgres@localhost:5432/school_transport"
    )

    FIREBASE_PROJECT_ID: str | None = None
    FIREBASE_CREDENTIALS_PATH: str | None = None
    FIREBASE_SERVICE_ACCOUNT_JSON: str | None = None

    RAZORPAY_KEY_ID: str | None = None
    RAZORPAY_KEY_SECRET: str | None = None

    ALLOWED_ORIGINS: str = (
        "http://localhost:5173,https://kamaleshshanmugam19-ui.github.io"
    )
    DUPLICATE_SCAN_WINDOW_SECONDS: int = 60

    @property
    def allowed_origins_list(self) -> list[str]:
        return [
            origin.strip().rstrip("/")
            for origin in self.ALLOWED_ORIGINS.split(",")
            if origin.strip()
        ]

    @property
    def normalized_database_url(self) -> str:
        """Normalizes Render/Railway postgres:// URLs for SQLAlchemy psycopg2."""
        raw = self.DATABASE_URL.strip()
        if raw.startswith("postgres://"):
            return raw.replace("postgres://", "postgresql+psycopg2://", 1)
        if raw.startswith("postgresql://"):
            return raw.replace("postgresql://", "postgresql+psycopg2://", 1)
        return raw

    @property
    def is_razorpay_configured(self) -> bool:
        key_id = (self.RAZORPAY_KEY_ID or "").strip()
        secret = (self.RAZORPAY_KEY_SECRET or "").strip()
        return bool(
            key_id
            and secret
            and "placeholder" not in key_id.lower()
            and "your_" not in key_id.lower()
            and "your_" not in secret.lower()
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
