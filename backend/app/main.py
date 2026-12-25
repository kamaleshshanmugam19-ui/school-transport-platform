from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth import get_firebase_status, init_firebase_admin
from app.config import get_settings
from app.database import create_tables, get_database_status
from app.routers import attendance, buses, payments, routes
from app.schemas.transport import HealthOut

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initializes Firebase Admin safely and prepares DB schema metadata."""
    init_firebase_admin()
    try:
        create_tables()
    except Exception:
        # Allow API boot & clean /api/health diagnostics if DB isn't reachable yet
        pass
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "FastAPI + PostgreSQL backend for School Transport Operations, Route "
        "Optimisation, QR Boarding Attendance, and Razorpay Fee Payments."
    ),
    lifespan=lifespan,
)

cors_origins = list(
    dict.fromkeys(
        [
            *settings.allowed_origins_list,
            "https://kamaleshshanmugam19-ui.github.io",
            "http://localhost:5173",
        ]
    )
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", tags=["Health"])
def root_status() -> dict[str, object]:
    """Root landing probe with quick links to health diagnostics and API docs."""
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "environment": settings.ENVIRONMENT,
        "health_url": "/api/health",
        "docs_url": "/docs",
    }


@app.get("/api/health", response_model=HealthOut, tags=["Health"])
def health_check() -> HealthOut:
    """Returns API, PostgreSQL, Firebase Auth, and Razorpay readiness status."""
    firebase_ready, firebase_msg = get_firebase_status()
    db_connected, db_msg = get_database_status()
    razorpay_ready = settings.is_razorpay_configured
    return HealthOut(
        status="ok",
        service=settings.APP_NAME,
        version=settings.APP_VERSION,
        environment=settings.ENVIRONMENT,
        database_connected=db_connected,
        database_message=db_msg or ("PostgreSQL connected" if db_connected else None),
        firebase_configured=firebase_ready,
        firebase_message=firebase_msg
        or ("Firebase Admin initialized" if firebase_ready else None),
        razorpay_configured=razorpay_ready,
        razorpay_mode="live_test_key" if razorpay_ready else "simulated_test",
        timestamp=datetime.now(timezone.utc),
    )


app.include_router(buses.router, prefix="/api")
app.include_router(routes.router, prefix="/api")
app.include_router(attendance.router, prefix="/api")
app.include_router(payments.router, prefix="/api")
