from datetime import date, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.attendance import Attendance
    from app.models.maintenance import MaintenanceLog
    from app.models.route import Route
    from app.models.user import User


class Bus(Base):
    """School transport bus fleet unit with mileage and preventive maintenance fields."""

    __tablename__ = "buses"

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True, default=lambda: f"bus-{uuid4().hex[:8]}"
    )
    bus_number: Mapped[str] = mapped_column(
        String(64), unique=True, index=True, nullable=False
    )
    driver_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    capacity: Mapped[int] = mapped_column(Integer, nullable=False, default=36)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="active", index=True
    )
    mileage_km: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    last_service_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    next_service_km: Mapped[float] = mapped_column(
        Float, nullable=False, default=10000.0
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    driver: Mapped["User | None"] = relationship(
        "User", back_populates="assigned_buses", foreign_keys=[driver_id]
    )
    routes: Mapped[list["Route"]] = relationship(
        "Route", back_populates="bus", cascade="all, delete-orphan"
    )
    attendance_logs: Mapped[list["Attendance"]] = relationship(
        "Attendance", back_populates="bus", cascade="all, delete-orphan"
    )
    maintenance_logs: Mapped[list["MaintenanceLog"]] = relationship(
        "MaintenanceLog", back_populates="bus", cascade="all, delete-orphan"
    )
