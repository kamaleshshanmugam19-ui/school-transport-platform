from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.attendance import Attendance
    from app.models.bus import Bus
    from app.models.payment import Payment


class User(Base):
    """Synced Firebase Auth user profile with transport RBAC role."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    firebase_uid: Mapped[str] = mapped_column(
        String(128), unique=True, index=True, nullable=False
    )
    email: Mapped[str] = mapped_column(
        String(255), unique=True, index=True, nullable=False
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="parent")
    full_name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    assigned_buses: Mapped[list["Bus"]] = relationship(
        "Bus", back_populates="driver", foreign_keys="Bus.driver_id"
    )
    driver_attendance_scans: Mapped[list["Attendance"]] = relationship(
        "Attendance", back_populates="driver", foreign_keys="Attendance.driver_id"
    )
    payments: Mapped[list["Payment"]] = relationship(
        "Payment", back_populates="parent", foreign_keys="Payment.parent_id"
    )
