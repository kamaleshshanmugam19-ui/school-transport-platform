import { auth, isFirebaseConfigured } from './firebase';

export const DEFAULT_API_BASE_URL =
  'https://school-transport-api-age7.onrender.com';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL?.trim() || DEFAULT_API_BASE_URL
).replace(/\/+$/, '');

export interface BackendHealthResponse {
  status: string;
  environment: string;
  database_connected: boolean;
  database_message?: string | null;
  firebase_configured: boolean;
  firebase_message?: string | null;
  razorpay_configured: boolean;
  timestamp: string;
}

export interface CreatePaymentOrderRequest {
  student_id: string;
  amount_inr: number;
  billing_month: string;
  currency?: string;
}

export interface CreatePaymentOrderResponse {
  id: string;
  student_id: string;
  amount_inr: number;
  amount_paise: number;
  currency: string;
  razorpay_order_id: string;
  key_id: string;
  status: string;
  billing_month?: string | null;
  simulated: boolean;
}

export interface VerifyPaymentRequest {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature?: string;
  simulated: boolean;
}

export interface VerifyPaymentResponse {
  verified: boolean;
  simulated: boolean;
  status: string;
  payment: {
    id: string;
    student_id: string;
    amount_inr: number;
    razorpay_order_id: string;
    razorpay_payment_id?: string | null;
    status: string;
    billing_month?: string | null;
    created_at: string;
  };
}

export interface ApiResult<T> {
  ok: boolean;
  status?: number;
  wakingUp?: boolean;
  fallbackReason?: string;
  data?: T;
}

async function buildHeaders(includeAuth: boolean): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (!includeAuth || !isFirebaseConfigured) {
    return headers;
  }

  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  } catch {
    // Non-fatal: downstream call handles unauthenticated fallback cleanly
  }

  return headers;
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    includeAuth?: boolean;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<ApiResult<T>> {
  const {
    method = 'GET',
    body,
    includeAuth = false,
    timeoutMs = 6000,
    signal: externalSignal,
  } = options;

  if (externalSignal?.aborted) {
    return {
      ok: false,
      fallbackReason: 'Request cancelled.',
    };
  }

  if (includeAuth) {
    const hasFirebaseUser = isFirebaseConfigured && Boolean(auth.currentUser);
    if (!hasFirebaseUser) {
      return {
        ok: false,
        fallbackReason:
          'Active Firebase Auth session required for backend verification — using local/Firestore fallback.',
      };
    }
  }

  const controller = new AbortController();
  let timedOut = false;
  const timerId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const headers = await buildHeaders(includeAuth);
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const detail =
        parsed &&
        typeof parsed === 'object' &&
        'detail' in parsed &&
        typeof (parsed as { detail?: unknown }).detail === 'string'
          ? (parsed as { detail: string }).detail
          : `Backend returned HTTP ${response.status}`;

      const isColdStartOrGateway =
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504;

      return {
        ok: false,
        status: response.status,
        wakingUp: isColdStartOrGateway,
        fallbackReason: detail,
      };
    }

    return {
      ok: true,
      status: response.status,
      data: parsed as T,
    };
  } catch (err) {
    if (timedOut) {
      return {
        ok: false,
        wakingUp: true,
        fallbackReason:
          'Render free-tier backend is waking up (timeout) — local/Firestore fallback active.',
      };
    }
    if (externalSignal?.aborted) {
      return {
        ok: false,
        fallbackReason: 'Request cancelled.',
      };
    }
    const msg = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      wakingUp: true,
      fallbackReason: `Backend unreachable (${msg}) — local/Firestore fallback active.`,
    };
  } finally {
    window.clearTimeout(timerId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export function fetchBackendHealth(options?: {
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<ApiResult<BackendHealthResponse>> {
  return requestJson<BackendHealthResponse>('/api/health', {
    method: 'GET',
    includeAuth: false,
    timeoutMs: options?.timeoutMs ?? 8000,
    signal: options?.signal,
  });
}

export function createBackendPaymentOrder(
  payload: CreatePaymentOrderRequest,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<ApiResult<CreatePaymentOrderResponse>> {
  return requestJson<CreatePaymentOrderResponse>('/api/payments/create-order', {
    method: 'POST',
    body: payload,
    includeAuth: true,
    timeoutMs: options?.timeoutMs ?? 5500,
    signal: options?.signal,
  });
}

export function verifyBackendPayment(
  payload: VerifyPaymentRequest,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<ApiResult<VerifyPaymentResponse>> {
  return requestJson<VerifyPaymentResponse>('/api/payments/verify', {
    method: 'POST',
    body: payload,
    includeAuth: true,
    timeoutMs: options?.timeoutMs ?? 5500,
    signal: options?.signal,
  });
}
