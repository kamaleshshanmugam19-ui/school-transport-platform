import hashlib
import hmac
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
import razorpay
from sqlalchemy.orm import Session

from app.auth import AuthenticatedUser, require_parent_or_admin
from app.config import get_settings
from app.database import get_db
from app.models.payment import Payment
from app.schemas.transport import (
    PaymentCreateOrderRequest,
    PaymentCreateOrderResponse,
    PaymentOut,
    PaymentVerifyRequest,
    PaymentVerifyResponse,
)

router = APIRouter(prefix="/payments", tags=["Payments"])


@router.post(
    "/create-order",
    response_model=PaymentCreateOrderResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_payment_order(
    payload: PaymentCreateOrderRequest,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(require_parent_or_admin),
) -> PaymentCreateOrderResponse:
    """
    Creates a Razorpay checkout order in paise when RAZORPAY_KEY_ID /
    RAZORPAY_KEY_SECRET are configured, or generates a simulated test order.
    """
    settings = get_settings()
    amount_paise = max(100, int(round(payload.amount_inr * 100)))
    currency = payload.currency.strip().upper() or "INR"
    receipt_ref = f"rcp_{payload.student_id}_{uuid4().hex[:8]}"

    simulated = not settings.is_razorpay_configured
    if not simulated:
        client = razorpay.Client(
            auth=(settings.RAZORPAY_KEY_ID or "", settings.RAZORPAY_KEY_SECRET or "")
        )
        try:
            rzp_order = client.order.create(
                {
                    "amount": amount_paise,
                    "currency": currency,
                    "receipt": receipt_ref,
                    "notes": {
                        "student_id": payload.student_id,
                        "billing_month": payload.billing_month,
                    },
                }
            )
            order_id = str(rzp_order["id"])
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Razorpay order creation failed: {exc}",
            ) from exc
        public_key_id = settings.RAZORPAY_KEY_ID or ""
    else:
        order_id = f"order_sim_{uuid4().hex[:12]}"
        public_key_id = "rzp_test_simulated_fallback"

    payment = Payment(
        student_id=payload.student_id.strip(),
        parent_id=current_user.db_user_id,
        amount_inr=payload.amount_inr,
        razorpay_order_id=order_id,
        status="created",
        billing_month=payload.billing_month,
    )
    db.add(payment)
    db.commit()
    db.refresh(payment)

    return PaymentCreateOrderResponse(
        id=payment.id,
        student_id=payment.student_id,
        amount_inr=payment.amount_inr,
        amount_paise=amount_paise,
        currency=currency,
        razorpay_order_id=order_id,
        key_id=public_key_id,
        status=payment.status,
        billing_month=payment.billing_month,
        simulated=simulated,
    )


@router.post("/verify", response_model=PaymentVerifyResponse)
def verify_payment(
    payload: PaymentVerifyRequest,
    db: Session = Depends(get_db),
    _user: AuthenticatedUser = Depends(require_parent_or_admin),
) -> PaymentVerifyResponse:
    """
    Verifies a Razorpay payment using server-side HMAC-SHA256 signature verification
    (or validates simulated test-mode orders when Razorpay secrets are absent).
    """
    payment = (
        db.query(Payment)
        .filter(Payment.razorpay_order_id == payload.razorpay_order_id.strip())
        .first()
    )
    if not payment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Payment order '{payload.razorpay_order_id}' not found.",
        )

    settings = get_settings()
    is_sim_order = payment.razorpay_order_id.startswith("order_sim_")

    if settings.is_razorpay_configured and not (payload.simulated and is_sim_order):
        if not payload.razorpay_signature.strip():
            payment.status = "failed"
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Missing razorpay_signature for live/test Razorpay verification.",
            )

        body = f"{payload.razorpay_order_id.strip()}|{payload.razorpay_payment_id.strip()}"
        expected_signature = hmac.new(
            (settings.RAZORPAY_KEY_SECRET or "").encode("utf-8"),
            body.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(
            expected_signature, payload.razorpay_signature.strip()
        ):
            payment.status = "failed"
            payment.razorpay_payment_id = payload.razorpay_payment_id.strip()
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid Razorpay payment signature.",
            )
    else:
        if not is_sim_order:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Cannot verify non-simulated Razorpay order without "
                    "RAZORPAY_KEY_SECRET configured."
                ),
            )

    payment.razorpay_payment_id = payload.razorpay_payment_id.strip()
    payment.status = "paid"
    db.commit()
    db.refresh(payment)

    return PaymentVerifyResponse(
        verified=True,
        simulated=is_sim_order,
        status=payment.status,
        payment=PaymentOut.model_validate(payment),
    )
