from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.auth import AuthenticatedUser, get_current_user, require_admin
from app.database import get_db
from app.models.route import Route
from app.schemas.transport import (
    RouteOptimizeRequest,
    RouteOptimizeResponse,
    RouteOut,
)
from app.utils.geo import optimize_stop_sequence

router = APIRouter(prefix="/routes", tags=["Routes"])


@router.get("", response_model=list[RouteOut])
def list_routes(
    bus_id: str | None = Query(default=None),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    _user: AuthenticatedUser = Depends(get_current_user),
) -> list[Route]:
    """Lists all school bus routes with ordered JSON stops and ETA estimates."""
    query = db.query(Route)
    if bus_id:
        query = query.filter(Route.bus_id == bus_id.strip())
    return query.order_by(Route.name.asc()).offset(skip).limit(limit).all()


@router.post("/{route_id}/optimize", response_model=RouteOptimizeResponse)
def optimize_route(
    route_id: str,
    payload: RouteOptimizeRequest | None = None,
    db: Session = Depends(get_db),
    _admin: AuthenticatedUser = Depends(require_admin),
) -> RouteOptimizeResponse:
    """
    Reorders route stops for minimum distance and computes delay-adjusted ETA
    (Admin only).
    """
    route = db.query(Route).filter(Route.id == route_id).first()
    if not route:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Route '{route_id}' not found.",
        )

    req = payload or RouteOptimizeRequest()
    source_stops = (
        [s.model_dump() for s in req.stops_override]
        if req.stops_override is not None
        else list(route.stops or [])
    )

    result = optimize_stop_sequence(
        stops=source_stops,
        origin_lat=req.origin_lat,
        origin_lng=req.origin_lng,
        avg_speed_kmh=req.avg_speed_kmh,
        delay_minutes=req.delay_minutes,
    )

    if req.apply_changes and result["optimised_stops"]:
        route.stops = result["optimised_stops"]
        route.total_distance_km = result["optimised_distance_km"]
        route.estimated_duration_min = result["delay_adjusted_duration_min"]
        db.add(route)
        db.commit()
        db.refresh(route)

    return RouteOptimizeResponse(
        route_id=route.id,
        route_name=route.name,
        bus_id=route.bus_id,
        applied=req.apply_changes,
        original_distance_km=result["original_distance_km"],
        optimised_distance_km=result["optimised_distance_km"],
        distance_saved_km=result["distance_saved_km"],
        distance_saved_pct=result["distance_saved_pct"],
        base_duration_min=result["base_duration_min"],
        delay_adjusted_duration_min=result["delay_adjusted_duration_min"],
        optimised_stops=result["optimised_stops"],
    )
