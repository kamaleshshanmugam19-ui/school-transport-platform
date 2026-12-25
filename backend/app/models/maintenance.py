from datetime import date, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import Date, DateTime, Float, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.bus import Bus


class MaintenanceLog(Base):
    """Preventive and corrective bus service records used in health prediction."""

    __tablename__ = "maintenance_logs"

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True, default=lambda: f"mnt-{uuid4().hex[:10]}"
    )
    bus_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("buses.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    issue: Mapped[str] = mapped_column(String(500), nullable=False)
    cost_inr: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    service_date: Mapped[date] = mapped_column(Date, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    bus: Mapped["Bus"] = relationship("Bus", back_populates="maintenance_logs")
