import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';
import {
  createBackendPaymentOrder,
  verifyBackendPayment,
  type CreatePaymentOrderResponse,
} from '../lib/api';
import { db, isFirebaseConfigured } from '../lib/firebase';
import type {
  BillingCycle,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
} from '../types/transport';

const RAZORPAY_CHECKOUT_SCRIPT_URL =
  'https://checkout.razorpay.com/v1/checkout.js';

export interface RazorpaySuccessPayload {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
}

export interface RazorpayErrorPayload {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
  };
}

interface RazorpayInstanceOptions {
  key: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  order_id?: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  notes?: Record<string, string>;
  theme?: {
    color?: string;
  };
  handler: (response: RazorpaySuccessPayload) => void;
  modal?: {
    ondismiss?: () => void;
  };
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (
    event: 'payment.failed',
    handler: (response: RazorpayErrorPayload) => void,
  ) => void;
}

type RazorpayConstructor = new (
  options: RazorpayInstanceOptions,
) => RazorpayCheckoutInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

export interface RazorpayKeyStatus {
  keyId: string;
  isConfigured: boolean;
}

export function getRazorpayKeyConfig(): RazorpayKeyStatus {
  const rawKey = import.meta.env.VITE_RAZORPAY_KEY_ID?.trim() ?? '';
  const isConfigured = Boolean(
    rawKey &&
      !rawKey.toLowerCase().includes('placeholder') &&
      rawKey.startsWith('rzp_'),
  );
  return {
    keyId: rawKey || 'rzp_test_VNPS_placeholder',
    isConfigured,
  };
}

let razorpayScriptLoadPromise: Promise<boolean> | null = null;

/**
 * Dynamically loads Razorpay Checkout (https://checkout.razorpay.com/v1/checkout.js) once.
 */
export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.Razorpay) {
    return Promise.resolve(true);
  }
  if (razorpayScriptLoadPromise) {
    return razorpayScriptLoadPromise;
  }

  razorpayScriptLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`,
    );
    if (existing) {
      if (window.Razorpay) {
        resolve(true);
        return;
      }
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), {
        once: true,
      });
      existing.addEventListener(
        'error',
        () => {
          razorpayScriptLoadPromise = null;
          resolve(false);
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_CHECKOUT_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      const ok = Boolean(window.Razorpay);
      if (!ok) razorpayScriptLoadPromise = null;
      resolve(ok);
    };
    script.onerror = () => {
      razorpayScriptLoadPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayScriptLoadPromise;
}

export interface BackendPaymentOrderContext {
  orderId: string;
  signature?: string;
  simulated: boolean;
}

export interface LaunchRazorpayCheckoutInput {
  studentId: string;
  studentName: string;
  parentName: string;
  parentEmail?: string;
  parentPhone?: string;
  busId: string;
  busCode: string;
  amountInr: number;
  month: string;
  schoolName: string;
  onSuccess: (
    paymentId: string,
    backendOrder?: BackendPaymentOrderContext,
  ) => void;
  onDismiss?: () => void;
  onError?: (reason: string) => void;
}

export interface LaunchRazorpayResult {
  launched: boolean;
  missingKey?: boolean;
  warning?: string;
  backendOrder?: BackendPaymentOrderContext;
}

export async function openRazorpayCheckout(
  input: LaunchRazorpayCheckoutInput,
): Promise<LaunchRazorpayResult> {
  const { keyId, isConfigured } = getRazorpayKeyConfig();

  // Attempt FastAPI POST /api/payments/create-order first; fall back gracefully if
  // Render free tier is waking up or user is in offline/demo session mode.
  const orderRes = await createBackendPaymentOrder({
    student_id: input.studentId,
    amount_inr: input.amountInr,
    billing_month: input.month,
    currency: 'INR',
  });
  const backendOrder: CreatePaymentOrderResponse | null =
    orderRes.ok && orderRes.data ? orderRes.data : null;

  const backendHasRealOrder = Boolean(
    backendOrder && !backendOrder.simulated && backendOrder.key_id,
  );
  const resolvedKey = isConfigured
    ? keyId
    : backendHasRealOrder && backendOrder
      ? backendOrder.key_id
      : '';

  const fallbackOrderCtx: BackendPaymentOrderContext | undefined = backendOrder
    ? {
        orderId: backendOrder.razorpay_order_id,
        simulated: backendOrder.simulated,
      }
    : undefined;

  if (!resolvedKey) {
    return {
      launched: false,
      missingKey: true,
      backendOrder: fallbackOrderCtx,
      warning:
        'VITE_RAZORPAY_KEY_ID is not configured — use Simulate Test Payment below or set a Razorpay Test Key in .env.',
    };
  }

  const loaded = await loadRazorpayScript();
  if (!loaded || typeof window === 'undefined' || !window.Razorpay) {
    return {
      launched: false,
      missingKey: false,
      backendOrder: fallbackOrderCtx,
      warning:
        'Could not load Razorpay Checkout script (offline or blocked) — use Simulate Test Payment below.',
    };
  }

  const amountPaise =
    backendOrder && !backendOrder.simulated
      ? backendOrder.amount_paise
      : Math.max(100, Math.round(input.amountInr * 100));

  const instance = new window.Razorpay({
    key: resolvedKey,
    amount: amountPaise,
    currency: 'INR',
    order_id:
      backendOrder && !backendOrder.simulated
        ? backendOrder.razorpay_order_id
        : undefined,
    name: input.schoolName,
    description: `${input.month} · ${input.studentName} (${input.busCode})`,
    prefill: {
      name: input.parentName,
      email: input.parentEmail,
      contact: input.parentPhone,
    },
    notes: {
      studentId: input.studentId,
      busId: input.busId,
      month: input.month,
    },
    theme: {
      color: '#2563EB',
    },
    handler: (response) => {
      if (response?.razorpay_payment_id) {
        const orderCtx: BackendPaymentOrderContext | undefined =
          response.razorpay_order_id || backendOrder
            ? {
                orderId:
                  response.razorpay_order_id ||
                  backendOrder?.razorpay_order_id ||
                  '',
                signature: response.razorpay_signature,
                simulated: Boolean(
                  backendOrder?.simulated ?? !response.razorpay_signature,
                ),
              }
            : undefined;
        input.onSuccess(response.razorpay_payment_id, orderCtx);
      } else {
        input.onError?.('Payment completed without a Razorpay payment ID.');
      }
    },
    modal: {
      ondismiss: () => {
        input.onDismiss?.();
      },
    },
  });

  instance.on('payment.failed', (errResp) => {
    const reason =
      errResp?.error?.description ||
      errResp?.error?.reason ||
      'Razorpay test payment failed.';
    input.onError?.(reason);
  });

  instance.open();
  return { launched: true };
}

/* ==========================================================================
   Cloud Firestore Transport Fee Receipts (payments collection)
   ========================================================================== */

export interface RecordPaymentReceiptInput {
  invoiceId?: string;
  schoolId: string;
  receiptId: string;
  studentId: string;
  studentName: string;
  parentName: string;
  busId: string;
  busCode: string;
  amount: number;
  paymentId: string;
  month: string;
  monthKey?: string;
  cycle: BillingCycle;
  method: PaymentMethod;
  dueDate?: string;
}

function resolveTimestampMs(rawTs: unknown, fallbackMs?: unknown): number {
  if (rawTs instanceof Timestamp) {
    return rawTs.toMillis();
  }
  if (
    rawTs &&
    typeof rawTs === 'object' &&
    'toMillis' in rawTs &&
    typeof (rawTs as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (rawTs as { toMillis: () => number }).toMillis();
  }
  if (
    rawTs &&
    typeof rawTs === 'object' &&
    'seconds' in rawTs &&
    typeof (rawTs as { seconds?: unknown }).seconds === 'number'
  ) {
    return (rawTs as { seconds: number }).seconds * 1000;
  }
  if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
    return rawTs;
  }
  if (typeof fallbackMs === 'number' && Number.isFinite(fallbackMs)) {
    return fallbackMs;
  }
  return Date.now();
}

function normalizePaymentStatus(raw: unknown): PaymentStatus {
  if (
    raw === 'paid' ||
    raw === 'pending' ||
    raw === 'overdue' ||
    raw === 'failed'
  ) {
    return raw;
  }
  return 'paid';
}

function mapFirestorePaymentDoc(
  docId: string,
  data: Record<string, unknown>,
): PaymentRecord {
  const status = normalizePaymentStatus(data.status);
  const resolvedTs = resolveTimestampMs(
    data.timestamp,
    data.paidAt ?? data.updatedAt,
  );
  const amountVal = Number(data.amount ?? data.amountInr ?? 2400);
  const monthLabel =
    typeof data.month === 'string' && data.month
      ? data.month
      : typeof data.billingPeriod === 'string' && data.billingPeriod
        ? data.billingPeriod
        : 'Dec 2026';
  const txId =
    typeof data.paymentId === 'string' && data.paymentId
      ? data.paymentId
      : typeof data.transactionId === 'string' && data.transactionId
        ? data.transactionId
        : docId;
  const rawMethod = data.method;
  const method: PaymentMethod | undefined =
    rawMethod === 'UPI' || rawMethod === 'Card' || rawMethod === 'NetBanking'
      ? rawMethod
      : status === 'paid'
        ? 'UPI'
        : undefined;
  const cycle: BillingCycle = data.cycle === 'yearly' ? 'yearly' : 'monthly';

  return {
    id:
      typeof data.invoiceId === 'string' && data.invoiceId
        ? data.invoiceId
        : docId,
    schoolId:
      typeof data.schoolId === 'string' && data.schoolId
        ? data.schoolId
        : 'school-01',
    receiptId:
      typeof data.receiptId === 'string' && data.receiptId
        ? data.receiptId
        : `RCP-${docId.slice(-6).toUpperCase()}`,
    studentId: typeof data.studentId === 'string' ? data.studentId : '',
    studentName:
      typeof data.studentName === 'string' && data.studentName
        ? data.studentName
        : 'Student',
    parentName:
      typeof data.parentName === 'string' && data.parentName
        ? data.parentName
        : 'Parent',
    busId: typeof data.busId === 'string' ? data.busId : '',
    busCode:
      typeof data.busCode === 'string' && data.busCode
        ? data.busCode
        : typeof data.busId === 'string' && data.busId
          ? data.busId
          : 'BUS',
    monthKey:
      typeof data.monthKey === 'string' && data.monthKey
        ? data.monthKey
        : '2026-12',
    billingPeriod: monthLabel,
    cycle,
    amountInr: Number.isFinite(amountVal) ? amountVal : 2400,
    status,
    transactionId: txId,
    method,
    paidAt: status === 'paid' ? resolvedTs : null,
    dueDate:
      typeof data.dueDate === 'string' && data.dueDate
        ? data.dueDate
        : '20 Dec 2026',
  };
}

/**
 * Writes a verified or simulated Razorpay fee receipt document to Firestore `payments`.
 */
export async function recordPaymentReceiptInFirestore(
  input: RecordPaymentReceiptInput,
): Promise<PaymentRecord> {
  const now = Date.now();
  const payload = {
    studentId: input.studentId,
    studentName: input.studentName,
    busId: input.busId,
    amount: input.amount,
    currency: 'INR' as const,
    paymentId: input.paymentId,
    month: input.month,
    status: 'paid' as const,
    timestamp: serverTimestamp(),
    // Auxiliary fields for digital receipt & ledger hydration
    invoiceId: input.invoiceId ?? '',
    schoolId: input.schoolId,
    receiptId: input.receiptId,
    parentName: input.parentName,
    busCode: input.busCode,
    billingPeriod: input.month,
    monthKey: input.monthKey ?? '2026-12',
    cycle: input.cycle,
    method: input.method,
    dueDate: input.dueDate ?? '20 Dec 2026',
    paidAt: now,
    updatedAt: now,
  };

  let docId = input.invoiceId || `pay-${now}`;
  if (isFirebaseConfigured) {
    const docRef = await addDoc(collection(db, 'payments'), payload);
    docId = docRef.id;
  }

  return {
    id: input.invoiceId || docId,
    schoolId: input.schoolId,
    receiptId: input.receiptId,
    studentId: input.studentId,
    studentName: input.studentName,
    parentName: input.parentName,
    busId: input.busId,
    busCode: input.busCode,
    monthKey: input.monthKey ?? '2026-12',
    billingPeriod: input.month,
    cycle: input.cycle,
    amountInr: input.amount,
    status: 'paid',
    transactionId: input.paymentId,
    method: input.method,
    paidAt: now,
    dueDate: input.dueDate ?? '20 Dec 2026',
  };
}

export function subscribeToPayments(
  onData: (records: PaymentRecord[]) => void,
  options?: { studentId?: string; maxItems?: number },
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return () => {};
  const maxItems = options?.maxItems ?? 100;
  const q = options?.studentId
    ? query(
        collection(db, 'payments'),
        where('studentId', '==', options.studentId),
      )
    : query(collection(db, 'payments'), limit(120));

  return onSnapshot(
    q,
    (snap) => {
      const records = snap.docs
        .map((d) =>
          mapFirestorePaymentDoc(
            d.id,
            d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
          ),
        )
        .sort((a, b) => (b.paidAt ?? 0) - (a.paidAt ?? 0))
        .slice(0, maxItems);
      onData(records);
    },
    (err) => {
      onError?.(err);
    },
  );
}

/* ==========================================================================
   FastAPI Backend Order + Verification with Cold-Start Fallback
   ========================================================================== */

export interface BackendSyncPaymentResult {
  verified: boolean;
  simulated?: boolean;
  wakingUp?: boolean;
  fallbackReason?: string;
}

export async function syncPaymentWithBackend(input: {
  studentId: string;
  amountInr: number;
  billingMonth: string;
  paymentId: string;
  orderContext?: BackendPaymentOrderContext;
}): Promise<BackendSyncPaymentResult> {
  let orderId = input.orderContext?.orderId ?? '';
  let simulated = input.orderContext?.simulated ?? true;
  const signature = input.orderContext?.signature ?? '';

  if (!orderId) {
    const createRes = await createBackendPaymentOrder({
      student_id: input.studentId,
      amount_inr: input.amountInr,
      billing_month: input.billingMonth,
      currency: 'INR',
    });
    if (!createRes.ok || !createRes.data) {
      return {
        verified: false,
        wakingUp: createRes.wakingUp,
        fallbackReason: createRes.fallbackReason,
      };
    }
    orderId = createRes.data.razorpay_order_id;
    simulated = createRes.data.simulated;
  }

  const verifyRes = await verifyBackendPayment({
    razorpay_order_id: orderId,
    razorpay_payment_id: input.paymentId,
    razorpay_signature: signature,
    simulated: simulated || !signature,
  });

  if (!verifyRes.ok || !verifyRes.data) {
    return {
      verified: false,
      wakingUp: verifyRes.wakingUp,
      fallbackReason: verifyRes.fallbackReason,
    };
  }

  return {
    verified: Boolean(verifyRes.data.verified),
    simulated: verifyRes.data.simulated,
  };
}

export async function finalizeFeePaymentPersistence(input: {
  firestoreInput: RecordPaymentReceiptInput;
  backendContext?: BackendPaymentOrderContext;
  onFirestoreSaved?: (saved: PaymentRecord) => void;
}): Promise<{ backendVerified: boolean; fallbackReason?: string }> {
  const [fsOutcome, apiOutcome] = await Promise.allSettled([
    recordPaymentReceiptInFirestore(input.firestoreInput),
    syncPaymentWithBackend({
      studentId: input.firestoreInput.studentId,
      amountInr: input.firestoreInput.amount,
      billingMonth: input.firestoreInput.month,
      paymentId: input.firestoreInput.paymentId,
      orderContext: input.backendContext,
    }),
  ]);

  if (fsOutcome.status === 'fulfilled') {
    input.onFirestoreSaved?.(fsOutcome.value);
  }

  if (apiOutcome.status === 'fulfilled') {
    return {
      backendVerified: apiOutcome.value.verified,
      fallbackReason: apiOutcome.value.fallbackReason,
    };
  }

  return {
    backendVerified: false,
    fallbackReason: 'Backend verification skipped — receipt stored safely.',
  };
}
