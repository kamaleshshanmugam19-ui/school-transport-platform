from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.auth import AuthenticatedUser, get_current_user, require_driver_or_admin
from app.config import get_settings
from app.database import get_db
from app.models.attendance import Attendance, ScanType
from app.models.bus import Bus
from app.schemas.transport import AttendanceOut, AttendanceScanRequest

router = APIRouter(prefix="/attendance", tags=["Attendance"])


@router.post("/scan", response_model=AttendanceOut, status_code=status.HTTP_201_CREATED)
def record_qr_scan(
    payload: AttendanceScanRequest,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(require_driver_or_admin),
) -> Attendance:
    """
    Validates a student QR boarding/drop-off scan, rejects duplicate scans inside
    the configured cooldown window, and persists the attendance audit record.
    """
    bus = db.query(Bus).filter(Bus.id == payload.bus_id.strip()).first()
    if not bus:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Bus '{payload.bus_id}' not found.",
        )

    settings = get_settings()
    now_utc = datetime.now(timezone.utc)
    cutoff = now_utc - timedelta(seconds=max(5, settings.DUPLICATE_SCAN_WINDOW_SECONDS))

    recent_duplicate = (
        db.query(Attendance)
        .filter(
            Attendance.student_id == payload.student_id.strip(),
            Attendance.bus_id == bus.id,
            Attendance.scan_type == payload.scan_type,
            Attendance.scanned_at >= cutoff,
        )
        .order_by(Attendance.scanned_at.desc())
        .first()
    )
    if recent_duplicate:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Duplicate {payload.scan_type.value} scan ignored for student "
                f"'{payload.student_id}' within {settings.DUPLICATE_SCAN_WINDOW_SECONDS}s."
            ),
        )

    attendance = Attendance(
        student_id=payload.student_id.strip(),
        student_name=payload.student_name.strip() if payload.student_name else None,
        bus_id=bus.id,
        driver_id=current_user.db_user_id,
        scan_type=payload.scan_type,
        stop_name=payload.stop_name.strip() if payload.stop_name else None,
        scanned_at=now_utc,
        lat=payload.lat,
        lng=payload.lng,
    )
    db.add(attendance)
    db.commit()
    db.refresh(attendance)
    return attendance


@router.get("/bus/{bus_id}", response_model=list[AttendanceOut])
def get_bus_attendance(
    bus_id: str,
    scan_type: ScanType | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    _user: AuthenticatedUser = Depends(get_current_user),
) -> list[Attendance]:
    """Lists recent QR boarding and drop-off scans for a specific bus."""
    bus = db.query(Bus).filter(Bus.id == bus_id.strip()).first()
    if not bus:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Bus '{bus_id}' not found.",
        )

    query = db.query(Attendance).filter(Attendance.bus_id == bus.id)
    if scan_type is not None:
        query = query.filter(Attendance.scan_type == scan_type)
    return query.order_by(Attendance.scanned_at.desc()).limit(limit).all()
