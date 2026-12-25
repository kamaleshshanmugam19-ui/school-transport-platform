# School Transport Management API (`backend/`)

FastAPI + PostgreSQL backend service engineered to work alongside the Vite React frontend in [`../school-transport-ui`](../school-transport-ui/) (deployed at https://kamaleshshanmugam19-ui.github.io/school-transport-platform/).

## Directory Structure

```text
backend/
├── .env.example
├── requirements.txt
├── README.md
└── app/
    ├── __init__.py
    ├── config.py          # Pydantic Settings configuration (.env)
    ├── database.py        # SQLAlchemy PostgreSQL engine, Base, SessionLocal, get_db()
    ├── auth.py            # Firebase Admin Bearer token middleware & RBAC dependencies
    ├── main.py            # FastAPI entrypoint, CORS, /api/health, router mounts
    ├── models/            # SQLAlchemy ORM models (User, Bus, Route, Attendance, Payment, MaintenanceLog)
    ├── schemas/           # Pydantic v2 request & response contracts
    ├── utils/             # Haversine distance, 2-opt route optimizer, maintenance scoring
    └── routers/           # Modular API endpoints under /api/*
```

## Local Setup (Windows / macOS / Linux)

1. **Create and activate a Python virtual environment (`Python 3.11+` recommended):**

   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

   *(On macOS / Linux: `python3 -m venv .venv && source .venv/bin/activate`)*

2. **Install dependencies:**

   ```powershell
   pip install -r requirements.txt
   ```

3. **Configure environment variables:**

   ```powershell
   Copy-Item .env.example .env
   ```

   Update `.env` with your values:
   - `DATABASE_URL`: PostgreSQL URL (`postgresql+psycopg2://postgres:postgres@localhost:5432/school_transport`).
   - `FIREBASE_PROJECT_ID`: Your Firebase project ID.
   - `FIREBASE_CREDENTIALS_PATH`: Path to your downloaded Firebase Admin service account JSON file (or use `FIREBASE_SERVICE_ACCOUNT_JSON` with the single-line JSON string on Render/Railway).
   - `RAZORPAY_KEY_ID` & `RAZORPAY_KEY_SECRET`: Optional Razorpay Test credentials (leave empty to use simulated test orders automatically).
   - `ALLOWED_ORIGINS`: Default `http://localhost:5173,https://kamaleshshanmugam19-ui.github.io`.

4. **Run the development server:**

   ```powershell
   uvicorn app.main:app --reload
   ```

5. **Inspect Swagger / OpenAPI documentation:**
   - Swagger UI: http://127.0.0.1:8000/docs
   - Health Check: http://127.0.0.1:8000/api/health

## Key API Endpoints

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | API, PostgreSQL, Firebase Admin, and Razorpay readiness check |
| `GET` | `/api/buses` | Authenticated | List fleet buses |
| `POST` | `/api/buses` | Admin | Register a new bus in the fleet |
| `GET` | `/api/buses/{id}/maintenance-prediction` | Authenticated | Predictive maintenance health score & service urgency |
| `GET` | `/api/routes` | Authenticated | List routes and stop JSON sequences |
| `POST` | `/api/routes/{id}/optimize` | Admin | Reorder stops (nearest-neighbor + 2-opt) & compute delay-adjusted ETA |
| `POST` | `/api/attendance/scan` | Driver / Admin | Record QR `BOARDED` / `DROPPED` scan with duplicate cooldown protection |
| `GET` | `/api/attendance/bus/{bus_id}` | Authenticated | Fetch QR scan logs for a bus |
| `POST` | `/api/payments/create-order` | Parent / Admin | Create Razorpay order (or simulated test order) in INR paise |
| `POST` | `/api/payments/verify` | Parent / Admin | Verify Razorpay HMAC-SHA256 signature and mark payment `paid` |

## Deploying on Render or Railway

- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Database:** Attach a managed PostgreSQL instance (`DATABASE_URL` with `postgres://` or `postgresql://` is automatically normalized by `app/config.py`).
- **Firebase Credentials:** Set `FIREBASE_SERVICE_ACCOUNT_JSON` (full service account JSON content) or upload the JSON secret file and point `FIREBASE_CREDENTIALS_PATH` to it.
- **CORS:** Keep `ALLOWED_ORIGINS=https://kamaleshshanmugam19-ui.github.io` (or include `http://localhost:5173` for testing).
