import enum
from datetime import datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import DateTime, Enum, Float, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.bus import Bus
    from app.models.user import User


class ScanType(str, enum.Enum):
    BOARDED = "BOARDED"
    DROPPED = "DROPPED"


class Attendance(Base):
    """QR student boarding & drop-off attendance audit log."""

    __tablename__ = "attendance"

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True, default=lambda: f"att-{uuid4().hex[:12]}"
    )
    student_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    student_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    bus_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("buses.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    driver_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    scan_type: Mapped[ScanType] = mapped_column(
        Enum(ScanType, name="attendance_scan_type", native_enum=False),
        nullable=False,
    )
    stop_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    scanned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True, nullable=False
    )
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)

    bus: Mapped["Bus"] = relationship("Bus", back_populates="attendance_logs")
    driver: Mapped["User | None"] = relationship(
        "User", back_populates="driver_attendance_scans", foreign_keys=[driver_id]
    )
