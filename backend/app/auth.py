import json
import logging
import os
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

import firebase_admin
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials, firestore
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models.user import User

logger = logging.getLogger("app.auth")

UserRole = Literal["admin", "driver", "parent"]
VALID_ROLES: frozenset[str] = frozenset({"admin", "driver", "parent"})

bearer_scheme = HTTPBearer(auto_error=False)

_firebase_init_error: str | None = None


@dataclass(frozen=True)
class AuthenticatedUser:
    """Verified Firebase identity resolved to PostgreSQL User & RBAC role."""

    uid: str
    email: str | None
    role: UserRole
    full_name: str
    db_user_id: int | None


def _parse_service_account_json(
    raw_value: str | None,
) -> tuple[dict[str, Any] | None, str | None]:
    """
    Safely parses FIREBASE_SERVICE_ACCOUNT_JSON from environment variables.
    Returns (cert_dict, None) on valid JSON, (None, None) when blank/empty,
    or (None, error_message) when non-empty JSON is malformed.
    """
    cleaned = (raw_value or "").strip().lstrip("\ufeff").strip()
    if not cleaned or cleaned.lower() in {"null", "none", "undefined", '""', "''"}:
        return None, None

    parsed: Any = None
    last_json_err: json.JSONDecodeError | None = None

    try:
        parsed = json.loads(cleaned)
        # Handle double-JSON-encoded strings (e.g. "\"{\\\"type\\\": ...}\"")
        if isinstance(parsed, str):
            inner = parsed.strip().lstrip("\ufeff").strip()
            if not inner or inner.lower() in {"null", "none", "undefined"}:
                return None, None
            parsed = json.loads(inner)
    except json.JSONDecodeError as exc:
        last_json_err = exc
        # Fallback if whole payload was wrapped in single/double quotes on Render
        if len(cleaned) >= 2 and (
            (cleaned.startswith("'") and cleaned.endswith("'"))
            or (cleaned.startswith('"') and cleaned.endswith('"'))
        ):
            unwrapped = cleaned[1:-1].strip().lstrip("\ufeff").strip()
            if not unwrapped:
                return None, None
            for candidate in (unwrapped, unwrapped.replace('\\"', '"')):
                try:
                    parsed = json.loads(candidate)
                    last_json_err = None
                    break
                except json.JSONDecodeError as retry_exc:
                    last_json_err = retry_exc

    if last_json_err is not None:
        return (
            None,
            "Malformed FIREBASE_SERVICE_ACCOUNT_JSON "
            f"(line {last_json_err.lineno}, col {last_json_err.colno}: {last_json_err.msg}). "
            "Paste the exact unquoted service-account JSON downloaded from Firebase Console.",
        )

    if parsed is None:
        return None, None

    if not isinstance(parsed, dict):
        return (
            None,
            "Malformed FIREBASE_SERVICE_ACCOUNT_JSON: expected a JSON object containing "
            "'client_email' and 'private_key'.",
        )

    missing_keys = [
        key for key in ("client_email", "private_key") if not parsed.get(key)
    ]
    if missing_keys:
        return (
            None,
            "Incomplete FIREBASE_SERVICE_ACCOUNT_JSON: missing required field(s) "
            f"{', '.join(missing_keys)}.",
        )

    private_key = parsed.get("private_key")
    if isinstance(private_key, str):
        parsed["private_key"] = (
            private_key.replace("\\\\n", "\n")
            .replace("\\n", "\n")
            .replace("\r\n", "\n")
        )

    return parsed, None


def init_firebase_admin() -> tuple[bool, str | None]:
    """
    Initializes Firebase Admin SDK lazily & non-fatally so local dev or
    unconfigured environments return clean HTTP 503 responses instead of crashing.
    """
    global _firebase_init_error

    if firebase_admin._apps:
        _firebase_init_error = None
        return True, None

    settings = get_settings()
    options = (
        {"projectId": settings.FIREBASE_PROJECT_ID.strip()}
        if settings.FIREBASE_PROJECT_ID and settings.FIREBASE_PROJECT_ID.strip()
        else None
    )

    try:
        cert_dict, json_err = _parse_service_account_json(
            settings.FIREBASE_SERVICE_ACCOUNT_JSON
        )
        if json_err:
            logger.warning("Firebase config error: %s", json_err)
            _firebase_init_error = json_err
            return False, _firebase_init_error

        if cert_dict is not None:
            cred = credentials.Certificate(cert_dict)
            firebase_admin.initialize_app(cred, options=options)
            _firebase_init_error = None
            return True, None

        creds_path = (settings.FIREBASE_CREDENTIALS_PATH or "").strip()
        if creds_path:
            if not os.path.isfile(creds_path):
                _firebase_init_error = (
                    f"Firebase credentials file not found at '{creds_path}'. "
                    "Set FIREBASE_SERVICE_ACCOUNT_JSON in Render Environment or "
                    "provide a valid local service-account JSON file."
                )
                return False, _firebase_init_error
            cred = credentials.Certificate(creds_path)
            firebase_admin.initialize_app(cred, options=options)
            _firebase_init_error = None
            return True, None

        if os.getenv("GOOGLE_APPLICATION_CREDENTIALS"):
            firebase_admin.initialize_app(options=options)
            _firebase_init_error = None
            return True, None

        _firebase_init_error = (
            "Firebase Admin credentials are not configured. Paste your Firebase "
            "service account JSON into FIREBASE_SERVICE_ACCOUNT_JSON."
        )
        return False, _firebase_init_error
    except Exception as exc:
        logger.warning("Failed to initialize Firebase Admin SDK: %s", exc)
        _firebase_init_error = f"Failed to initialize Firebase Admin SDK: {exc}"
        return False, _firebase_init_error


def get_firebase_status() -> tuple[bool, str | None]:
    return init_firebase_admin()


def _resolve_role_from_firestore(uid: str) -> tuple[str | None, str | None, str | None]:
    """Reads role/name/phone from existing Firestore users/{uid} document if present."""
    try:
        fs_client = firestore.client()
        snap = fs_client.collection("users").document(uid).get()
        if not snap.exists:
            return None, None, None
        data = snap.to_dict() or {}
        raw_role = data.get("role")
        name = data.get("name") or data.get("full_name")
        phone = data.get("phone")
        return (
            raw_role if isinstance(raw_role, str) else None,
            name.strip() if isinstance(name, str) and name.strip() else None,
            phone.strip() if isinstance(phone, str) and phone.strip() else None,
        )
    except Exception:
        return None, None, None


def _sync_postgres_user(
    db: Session,
    uid: str,
    email: str | None,
    decoded_token: dict[str, object],
) -> User:
    """Finds or creates the User row in PostgreSQL matching a Firebase Auth user."""
    existing = db.query(User).filter(User.firebase_uid == uid).first()
    if existing:
        return existing

    claim_role = decoded_token.get("role")
    role_str: str | None = (
        claim_role if isinstance(claim_role, str) and claim_role in VALID_ROLES else None
    )

    fs_role, fs_name, fs_phone = _resolve_role_from_firestore(uid)
    if not role_str and fs_role in VALID_ROLES:
        role_str = fs_role

    resolved_role: str = role_str or "parent"
    token_name = decoded_token.get("name")
    resolved_name = (
        fs_name
        or (token_name.strip() if isinstance(token_name, str) and token_name.strip() else None)
        or (email.split("@")[0] if email else "Transport User")
    )
    resolved_email = email or f"{uid}@firebase.local"

    user = User(
        firebase_uid=uid,
        email=resolved_email,
        role=resolved_role,
        full_name=resolved_name,
        phone=fs_phone,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing_retry = db.query(User).filter(User.firebase_uid == uid).first()
        if existing_retry:
            return existing_retry
        raise
    db.refresh(user)
    return user


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> AuthenticatedUser:
    """Verifies Firebase ID token from Authorization: Bearer <token>."""
    ready, init_err = init_firebase_admin()
    if not ready:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=init_err
            or "Firebase authentication is unavailable because credentials are not configured.",
        )

    if creds is None or creds.scheme.lower() != "bearer" or not creds.credentials.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization: Bearer <token> header.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = creds.credentials.strip()
    try:
        decoded = firebase_auth.verify_id_token(token, check_revoked=False)
    except firebase_auth.ExpiredIdTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Firebase ID token has expired. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except firebase_auth.RevokedIdTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Firebase ID token has been revoked.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid Firebase authentication token: {exc}",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    uid = str(decoded.get("uid") or decoded.get("sub") or "").strip()
    if not uid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token payload missing Firebase UID.",
        )

    raw_email = decoded.get("email")
    email = raw_email.strip() if isinstance(raw_email, str) and raw_email.strip() else None

    db_user = _sync_postgres_user(db, uid=uid, email=email, decoded_token=decoded)
    role_value: UserRole = (
        db_user.role if db_user.role in VALID_ROLES else "parent"  # type: ignore[assignment]
    )

    return AuthenticatedUser(
        uid=uid,
        email=db_user.email,
        role=role_value,
        full_name=db_user.full_name,
        db_user_id=db_user.id,
    )


def require_roles(*allowed_roles: UserRole) -> Callable[..., AuthenticatedUser]:
    """Dependency factory enforcing that the authenticated Firebase user holds one of allowed_roles."""

    def _dependency(
        current_user: AuthenticatedUser = Depends(get_current_user),
    ) -> AuthenticatedUser:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Access denied for role '{current_user.role}'. "
                    f"Required role: {', '.join(allowed_roles)}."
                ),
            )
        return current_user

    return _dependency


require_admin = require_roles("admin")
require_driver = require_roles("driver")
require_parent = require_roles("parent")
require_driver_or_admin = require_roles("driver", "admin")
require_parent_or_admin = require_roles("parent", "admin")
