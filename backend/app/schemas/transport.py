from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.attendance import ScanType


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------
class HealthOut(BaseModel):
    status: str
    service: str = "School Transport Operations & ETA API"
    version: str = "1.0.0"
    environment: str
    database_connected: bool
    database_message: str | None = None
    firebase_configured: bool
    firebase_message: str | None = None
    razorpay_configured: bool
    razorpay_mode: Literal["live_test_key", "simulated_test"] = "simulated_test"
    timestamp: datetime


# ---------------------------------------------------------------------------
# Buses & Predictive Maintenance
# ---------------------------------------------------------------------------
class BusCreate(BaseModel):
    id: str | None = Field(default=None, max_length=64)
    bus_number: str = Field(..., min_length=2, max_length=64)
    driver_id: int | None = None
    capacity: int = Field(default=36, ge=1, le=120)
    status: str = Field(default="active", max_length=32)
    mileage_km: float = Field(default=0.0, ge=0.0)
    last_service_date: date | None = None
    next_service_km: float = Field(default=10000.0, gt=0.0)


class BusOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    bus_number: str
    driver_id: int | None
    capacity: int
    status: str
    mileage_km: float
    last_service_date: date | None
    next_service_km: float
    created_at: datetime


class MaintenancePredictionOut(BaseModel):
    bus_id: str
    bus_number: str
    health_score: int
    risk_level: Literal["low", "medium", "high", "critical"]
    mileage_km: float
    next_service_km: float
    km_until_service: float
    last_service_date: date | None
    days_since_last_service: int | None
    maintenance_log_count: int
    recommended_action: str
    factors: list[str]


# ---------------------------------------------------------------------------
# Routes & Optimization
# ---------------------------------------------------------------------------
class RouteStopInput(BaseModel):
    id: str
    name: str
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    scheduled_time: str | None = None
    sequence: int | None = None


class RouteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    bus_id: str | None
    stops: list[dict[str, Any]]
    total_distance_km: float
    estimated_duration_min: int
    updated_at: datetime


class RouteOptimizeRequest(BaseModel):
    delay_minutes: int = Field(default=0, ge=0, le=180)
    avg_speed_kmh: float = Field(default=24.0, gt=5.0, le=90.0)
    origin_lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    origin_lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    apply_changes: bool = True
    stops_override: list[RouteStopInput] | None = None


class RouteOptimizeResponse(BaseModel):
    route_id: str
    route_name: str
    bus_id: str | None
    applied: bool
    original_distance_km: float
    optimised_distance_km: float
    distance_saved_km: float
    distance_saved_pct: float
    base_duration_min: int
    delay_adjusted_duration_min: int
    optimised_stops: list[dict[str, Any]]


# ---------------------------------------------------------------------------
# QR Boarding Attendance
# ---------------------------------------------------------------------------
class AttendanceScanRequest(BaseModel):
    student_id: str = Field(..., min_length=1, max_length=64)
    bus_id: str = Field(..., min_length=1, max_length=64)
    scan_type: ScanType
    student_name: str | None = Field(default=None, max_length=255)
    stop_name: str | None = Field(default=None, max_length=255)
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lng: float | None = Field(default=None, ge=-180.0, le=180.0)

    @field_validator("scan_type", mode="before")
    @classmethod
    def normalize_scan_type(cls, value: Any) -> Any:
        if isinstance(value, str):
            upper = value.strip().upper()
            if upper in ("DROPPED_OFF", "DROP", "DROPPED"):
                return "DROPPED"
            if upper in ("BOARDED", "BOARD"):
                return "BOARDED"
        return value


class AttendanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    student_id: str
    student_name: str | None
    bus_id: str
    driver_id: int | None
    scan_type: ScanType
    stop_name: str | None
    scanned_at: datetime
    lat: float | None
    lng: float | None


# ---------------------------------------------------------------------------
# Payments (Razorpay Test/Live & Verification)
# ---------------------------------------------------------------------------
class PaymentCreateOrderRequest(BaseModel):
    student_id: str = Field(..., min_length=1, max_length=64)
    amount_inr: float = Field(..., gt=0.0, le=500000.0)
    billing_month: str = Field(default="Dec 2026", max_length=64)
    currency: str = Field(default="INR", max_length=8)


class PaymentCreateOrderResponse(BaseModel):
    id: str
    student_id: str
    amount_inr: float
    amount_paise: int
    currency: str
    razorpay_order_id: str
    key_id: str
    status: str
    billing_month: str | None
    simulated: bool


class PaymentVerifyRequest(BaseModel):
    razorpay_order_id: str = Field(..., min_length=3, max_length=128)
    razorpay_payment_id: str = Field(..., min_length=3, max_length=128)
    razorpay_signature: str = Field(default="", max_length=256)
    simulated: bool = False


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    student_id: str
    parent_id: int | None
    amount_inr: float
    razorpay_order_id: str
    razorpay_payment_id: str | None
    status: str
    billing_month: str | None
    created_at: datetime


class PaymentVerifyResponse(BaseModel):
    verified: bool
    simulated: bool
    status: str
    payment: PaymentOut
