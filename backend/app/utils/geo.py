from datetime import date, datetime
import math
from typing import Any

from app.models.bus import Bus


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Computes great-circle distance in kilometers between two WGS84 points."""
    earth_radius_km = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return earth_radius_km * c


def _path_distance_km(
    stops: list[dict[str, Any]],
    origin_lat: float | None = None,
    origin_lng: float | None = None,
) -> float:
    if not stops:
        return 0.0
    total = 0.0
    if origin_lat is not None and origin_lng is not None:
        total += haversine_km(
            origin_lat,
            origin_lng,
            float(stops[0]["lat"]),
            float(stops[0]["lng"]),
        )
    for idx in range(len(stops) - 1):
        total += haversine_km(
            float(stops[idx]["lat"]),
            float(stops[idx]["lng"]),
            float(stops[idx + 1]["lat"]),
            float(stops[idx + 1]["lng"]),
        )
    # Apply realistic road network multiplier
    return round(total * 1.24, 2)


def _format_delay_adjusted_clock(base_time: str | None, delay_minutes: int) -> str | None:
    if not base_time:
        return None
    for fmt in ("%I:%M %p", "%H:%M"):
        try:
            parsed = datetime.strptime(base_time.strip(), fmt)
            total_mins = (parsed.hour * 60 + parsed.minute + delay_minutes) % 1440
            h24, mins = divmod(total_mins, 60)
            if fmt == "%I:%M %p":
                period = "PM" if h24 >= 12 else "AM"
                h12 = h24 % 12 or 12
                return f"{h12:02d}:{mins:02d} {period}"
            return f"{h24:02d}:{mins:02d}"
        except ValueError:
            continue
    return base_time


def optimize_stop_sequence(
    stops: list[dict[str, Any]],
    origin_lat: float | None = None,
    origin_lng: float | None = None,
    avg_speed_kmh: float = 24.0,
    delay_minutes: int = 0,
) -> dict[str, Any]:
    """
    Reorders bus stops using nearest-neighbor + 2-opt local refinement and
    computes delay-adjusted travel duration and per-stop ETA estimates.
    """
    if not stops:
        return {
            "original_distance_km": 0.0,
            "optimised_distance_km": 0.0,
            "distance_saved_km": 0.0,
            "distance_saved_pct": 0.0,
            "base_duration_min": 0,
            "delay_adjusted_duration_min": max(0, delay_minutes),
            "optimised_stops": [],
        }

    copied = [dict(s) for s in stops]
    original_distance_km = _path_distance_km(copied, origin_lat, origin_lng)

    # Nearest-neighbor heuristic starting from depot origin or first stop
    remaining = copied[:]
    ordered: list[dict[str, Any]] = []
    if origin_lat is not None and origin_lng is not None:
        curr_lat, curr_lng = origin_lat, origin_lng
    else:
        first = remaining.pop(0)
        ordered.append(first)
        curr_lat, curr_lng = float(first["lat"]), float(first["lng"])

    while remaining:
        nearest_idx = min(
            range(len(remaining)),
            key=lambda i: haversine_km(
                curr_lat,
                curr_lng,
                float(remaining[i]["lat"]),
                float(remaining[i]["lng"]),
            ),
        )
        chosen = remaining.pop(nearest_idx)
        ordered.append(chosen)
        curr_lat, curr_lng = float(chosen["lat"]), float(chosen["lng"])

    # Lightweight 2-opt pass (preserving start stop if no explicit origin)
    start_fix = 0 if (origin_lat is not None and origin_lng is not None) else 1
    improved = True
    while improved and len(ordered) - start_fix >= 3:
        improved = False
        best_dist = _path_distance_km(ordered, origin_lat, origin_lng)
        for i in range(start_fix, len(ordered) - 1):
            for j in range(i + 1, len(ordered)):
                candidate = ordered[:i] + list(reversed(ordered[i : j + 1])) + ordered[j + 1 :]
                cand_dist = _path_distance_km(candidate, origin_lat, origin_lng)
                if cand_dist < best_dist:
                    ordered = candidate
                    best_dist = cand_dist
                    improved = True

    optimised_distance_km = _path_distance_km(ordered, origin_lat, origin_lng)
    distance_saved_km = round(max(0.0, original_distance_km - optimised_distance_km), 2)
    distance_saved_pct = (
        round((distance_saved_km / original_distance_km) * 100, 1)
        if original_distance_km > 0
        else 0.0
    )

    effective_speed = max(8.0, avg_speed_kmh)
    dwell_min_per_stop = 2
    cumulative_min = 0
    prev_lat = origin_lat
    prev_lng = origin_lng
    final_stops: list[dict[str, Any]] = []

    for seq_idx, stop in enumerate(ordered, start=1):
        lat = float(stop["lat"])
        lng = float(stop["lng"])
        if prev_lat is not None and prev_lng is not None:
            leg_km = round(haversine_km(prev_lat, prev_lng, lat, lng) * 1.24, 2)
        else:
            leg_km = 0.0
        leg_mins = max(1, round((leg_km / effective_speed) * 60)) if leg_km > 0 else 0
        cumulative_min += leg_mins + (dwell_min_per_stop if seq_idx > 1 else 0)
        adjusted_eta_min = max(1, cumulative_min + max(0, delay_minutes))

        stop_copy = dict(stop)
        stop_copy["sequence"] = seq_idx
        stop_copy["distance_from_prev_km"] = leg_km
        stop_copy["eta_minutes"] = adjusted_eta_min
        if "scheduled_time" in stop_copy:
            stop_copy["estimated_time"] = _format_delay_adjusted_clock(
                stop_copy.get("scheduled_time"),
                delay_minutes,
            )
        final_stops.append(stop_copy)
        prev_lat, prev_lng = lat, lng

    base_duration_min = max(
        5,
        round((optimised_distance_km / effective_speed) * 60)
        + max(0, len(final_stops) - 1) * dwell_min_per_stop,
    )
    delay_adjusted_duration_min = base_duration_min + max(0, delay_minutes)

    return {
        "original_distance_km": original_distance_km,
        "optimised_distance_km": optimised_distance_km,
        "distance_saved_km": distance_saved_km,
        "distance_saved_pct": distance_saved_pct,
        "base_duration_min": base_duration_min,
        "delay_adjusted_duration_min": delay_adjusted_duration_min,
        "optimised_stops": final_stops,
    }


def compute_maintenance_prediction(
    bus: Bus,
    maintenance_log_count: int,
    today: date | None = None,
) -> dict[str, Any]:
    """
    Calculates a 0-100 fleet health score & preventive service recommendation
    using bus odometer mileage, next_service_km threshold, last_service_date,
    and historical maintenance frequency.
    """
    ref_today = today or date.today()
    km_until_service = round(bus.next_service_km - bus.mileage_km, 1)
    days_since_last_service: int | None = (
        (ref_today - bus.last_service_date).days if bus.last_service_date else None
    )

    score = 100
    factors: list[str] = []

    if km_until_service <= 0:
        score -= 40
        factors.append(
            f"Service threshold exceeded by {abs(km_until_service):.0f} km."
        )
    elif km_until_service <= 500:
        score -= 22
        factors.append(f"Only {km_until_service:.0f} km remaining before scheduled service.")
    elif km_until_service <= 1500:
        score -= 10
        factors.append(f"Approaching service mark ({km_until_service:.0f} km remaining).")

    if days_since_last_service is None:
        score -= 12
        factors.append("No last_service_date recorded in ledger.")
    elif days_since_last_service >= 180:
        score -= 30
        factors.append(
            f"Last serviced {days_since_last_service} days ago (>= 180-day limit)."
        )
    elif days_since_last_service >= 120:
        score -= 15
        factors.append(
            f"Last serviced {days_since_last_service} days ago (>= 120-day advisory)."
        )

    if maintenance_log_count >= 5:
        score -= 15
        factors.append(f"High corrective log volume ({maintenance_log_count} logs).")
    elif maintenance_log_count >= 3:
        score -= 8
        factors.append(f"Moderate maintenance history ({maintenance_log_count} logs).")

    health_score = max(5, min(100, score))

    if health_score < 50:
        risk_level = "critical"
        recommended_action = (
            "Immediate workshop inspection required before next morning dispatch."
        )
    elif health_score < 70:
        risk_level = "high"
        recommended_action = (
            "Schedule preventive maintenance within the next 3 days."
        )
    elif health_score < 85:
        risk_level = "medium"
        recommended_action = "Plan routine oil, brake, and tire check within 2 weeks."
    else:
        risk_level = "low"
        recommended_action = "Fleet unit healthy; continue standard inspection schedule."

    if not factors:
        factors.append("Mileage and service intervals are well within safe limits.")

    return {
        "bus_id": bus.id,
        "bus_number": bus.bus_number,
        "health_score": health_score,
        "risk_level": risk_level,
        "mileage_km": bus.mileage_km,
        "next_service_km": bus.next_service_km,
        "km_until_service": km_until_service,
        "last_service_date": bus.last_service_date,
        "days_since_last_service": days_since_last_service,
        "maintenance_log_count": maintenance_log_count,
        "recommended_action": recommended_action,
        "factors": factors,
    }
