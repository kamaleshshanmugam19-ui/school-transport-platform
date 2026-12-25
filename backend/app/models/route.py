from datetime import datetime
from typing import TYPE_CHECKING, Any
from uuid import uuid4

from sqlalchemy import DateTime, Float, ForeignKey, Integer, JSON, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.bus import Bus


class Route(Base):
    """Ordered bus corridor with JSON stop sequence, total distance, and duration."""

    __tablename__ = "routes"

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True, default=lambda: f"route-{uuid4().hex[:8]}"
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    bus_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("buses.id", ondelete="SET NULL"), nullable=True, index=True
    )
    stops: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, nullable=False, default=list
    )
    total_distance_km: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0
    )
    estimated_duration_min: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    bus: Mapped["Bus | None"] = relationship("Bus", back_populates="routes")
