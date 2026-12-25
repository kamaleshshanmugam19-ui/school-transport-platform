from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import AuthenticatedUser, get_current_user, require_admin
from app.database import get_db
from app.models.bus import Bus
from app.models.maintenance import MaintenanceLog
from app.models.user import User
from app.schemas.transport import BusCreate, BusOut, MaintenancePredictionOut
from app.utils.geo import compute_maintenance_prediction

router = APIRouter(prefix="/buses", tags=["Buses"])


@router.get("", response_model=list[BusOut])
def list_buses(
    status_filter: str | None = Query(default=None, alias="status"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    _user: AuthenticatedUser = Depends(get_current_user),
) -> list[Bus]:
    """Lists all fleet buses registered in PostgreSQL."""
    query = db.query(Bus)
    if status_filter:
        query = query.filter(Bus.status == status_filter.strip().lower())
    return query.order_by(Bus.bus_number.asc()).offset(skip).limit(limit).all()


@router.post("", response_model=BusOut, status_code=status.HTTP_201_CREATED)
def create_bus(
    payload: BusCreate,
    db: Session = Depends(get_db),
    _admin: AuthenticatedUser = Depends(require_admin),
) -> Bus:
    """Registers a new bus unit in the fleet (Admin only)."""
    existing = (
        db.query(Bus).filter(Bus.bus_number == payload.bus_number.strip()).first()
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Bus with bus_number '{payload.bus_number}' already exists.",
        )

    if payload.driver_id is not None:
        driver = db.query(User).filter(User.id == payload.driver_id).first()
        if not driver:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Driver user id={payload.driver_id} not found.",
            )

    bus_kwargs: dict[str, object] = {
        "bus_number": payload.bus_number.strip(),
        "driver_id": payload.driver_id,
        "capacity": payload.capacity,
        "status": payload.status.strip().lower(),
        "mileage_km": payload.mileage_km,
        "last_service_date": payload.last_service_date,
        "next_service_km": payload.next_service_km,
    }
    if payload.id and payload.id.strip():
        bus_kwargs["id"] = payload.id.strip()

    bus = Bus(**bus_kwargs)
    db.add(bus)
    db.commit()
    db.refresh(bus)
    return bus


@router.get("/{bus_id}/maintenance-prediction", response_model=MaintenancePredictionOut)
def get_maintenance_prediction(
    bus_id: str,
    db: Session = Depends(get_db),
    _user: AuthenticatedUser = Depends(get_current_user),
) -> MaintenancePredictionOut:
    """Computes predictive maintenance score using mileage, last service date, and logs."""
    bus = db.query(Bus).filter(Bus.id == bus_id).first()
    if not bus:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Bus '{bus_id}' not found.",
        )

    log_count = (
        db.query(func.count(MaintenanceLog.id))
        .filter(MaintenanceLog.bus_id == bus.id)
        .scalar()
        or 0
    )
    prediction = compute_maintenance_prediction(bus, maintenance_log_count=int(log_count))
    return MaintenancePredictionOut(**prediction)
