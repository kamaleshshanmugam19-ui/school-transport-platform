import {
  CheckCircleOutlined,
  CloudServerOutlined,
  ExclamationCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { Tag, Tooltip } from 'antd';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  API_BASE_URL,
  fetchBackendHealth,
  type ApiResult,
  type BackendHealthResponse,
} from '../lib/api';

interface HealthBadgeState {
  loading: boolean;
  wakingUp: boolean;
  health: BackendHealthResponse | null;
  error: string | null;
}

function toHealthBadgeState(
  res: ApiResult<BackendHealthResponse>,
): HealthBadgeState {
  if (res.ok && res.data) {
    return {
      loading: false,
      wakingUp: false,
      health: res.data,
      error: null,
    };
  }
  return {
    loading: false,
    wakingUp: Boolean(res.wakingUp),
    health: null,
    error: res.fallbackReason ?? 'Render API sleeping',
  };
}

export const BackendHealthBadge = memo(function BackendHealthBadge() {
  const [state, setState] = useState<HealthBadgeState>({
    loading: true,
    wakingUp: false,
    health: null,
    error: null,
  });
  const abortRef = useRef<AbortController | null>(null);
  const retryTimerRef = useRef<number | null>(null);

  const handleRetry = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState((prev) => ({ ...prev, loading: true, error: null }));
    void fetchBackendHealth({
      signal: controller.signal,
      timeoutMs: 15000,
    }).then((res) => {
      if (!controller.signal.aborted) {
        setState(toHealthBadgeState(res));
      }
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;

    void fetchBackendHealth({
      signal: controller.signal,
      timeoutMs: 15000,
    }).then((res) => {
      if (controller.signal.aborted) return;
      if (res.ok || !res.wakingUp) {
        setState(toHealthBadgeState(res));
        return;
      }

      // Render free tier may still be booting on cold start; perform one automatic follow-up probe
      setState({
        loading: true,
        wakingUp: true,
        health: null,
        error: res.fallbackReason ?? 'Waking Render backend…',
      });
      retryTimerRef.current = window.setTimeout(() => {
        if (controller.signal.aborted) return;
        void fetchBackendHealth({
          signal: controller.signal,
          timeoutMs: 20000,
        }).then((retryRes) => {
          if (!controller.signal.aborted) {
            setState(toHealthBadgeState(retryRes));
          }
        });
      }, 2500);
    });

    return () => {
      controller.abort();
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  const { loading, wakingUp, health, error } = state;

  if (loading && !health) {
    return (
      <Tooltip title={`Checking FastAPI health (${API_BASE_URL}/api/health)`}>
        <Tag
          color="processing"
          variant="filled"
          icon={<SyncOutlined spin />}
          style={{ marginInlineEnd: 0, cursor: 'pointer' }}
          onClick={handleRetry}
        >
          API Waking…
        </Tag>
      </Tooltip>
    );
  }

  if (health) {
    const fullyReady =
      health.database_connected && health.firebase_configured;
    const tooltipLines = [
      `Backend: ${API_BASE_URL} (${health.environment})`,
      `PostgreSQL: ${health.database_connected ? 'Connected' : 'Disconnected'}${
        health.database_message ? ` (${health.database_message})` : ''
      }`,
      `Firebase Admin: ${health.firebase_configured ? 'Configured' : 'Pending'}${
        health.firebase_message ? ` (${health.firebase_message})` : ''
      }`,
      `Razorpay: ${health.razorpay_configured ? 'Configured' : 'Simulated Test Mode'}`,
      'Click to refresh /api/health',
    ].join(' · ');

    return (
      <Tooltip title={tooltipLines}>
        <Tag
          color={fullyReady ? 'success' : 'warning'}
          variant="filled"
          icon={
            loading ? (
              <SyncOutlined spin />
            ) : fullyReady ? (
              <CheckCircleOutlined />
            ) : (
              <ExclamationCircleOutlined />
            )
          }
          style={{ marginInlineEnd: 0, cursor: 'pointer' }}
          onClick={handleRetry}
        >
          {fullyReady ? 'Backend Healthy · DB + Auth OK' : 'API Online · Setup Pending'}
        </Tag>
      </Tooltip>
    );
  }

  return (
    <Tooltip
      title={`${error ?? 'Render backend waking up'} (${API_BASE_URL}). Click to retry /api/health.`}
    >
      <Tag
        color={wakingUp ? 'gold' : 'default'}
        variant="filled"
        icon={loading ? <SyncOutlined spin /> : <CloudServerOutlined />}
        style={{ marginInlineEnd: 0, cursor: 'pointer' }}
        onClick={handleRetry}
      >
        API Fallback (Click to Retry)
      </Tag>
    </Tooltip>
  );
});
