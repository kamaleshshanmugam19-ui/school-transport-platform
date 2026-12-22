import { memo } from 'react';
import type { DriverPresenceStatus } from '../types/transport';
import { formatSecondsAgo, useT, useTransportStore } from '../store/useTransportStore';

interface DriverPresenceBadgeProps {
  status: DriverPresenceStatus;
  lastSeenAt?: number;
  nowMs?: number;
  showLastSeen?: boolean;
  compact?: boolean;
  longLabel?: boolean;
}

const LONG_LABELS: Record<DriverPresenceStatus, string> = {
  active: 'Active (Sharing Live)',
  online: 'Online (Idle)',
  stale: 'Stale GPS (>30s)',
  offline: 'Offline',
};

const SHORT_KEY_MAP: Record<
  DriverPresenceStatus,
  'presence.active' | 'presence.online' | 'presence.stale' | 'presence.offline'
> = {
  active: 'presence.active',
  online: 'presence.online',
  stale: 'presence.stale',
  offline: 'presence.offline',
};

export const DriverPresenceBadge = memo(function DriverPresenceBadge({
  status,
  lastSeenAt,
  nowMs: nowMsProp,
  showLastSeen = false,
  compact = false,
  longLabel = false,
}: DriverPresenceBadgeProps) {
  const t = useT();
  const storeNowMs = useTransportStore((s) =>
    showLastSeen && nowMsProp === undefined
      ? Math.floor(s.nowMs / 2000) * 2000
      : 0,
  );
  const nowMs = nowMsProp ?? storeNowMs;

  const label = longLabel ? LONG_LABELS[status] : t(SHORT_KEY_MAP[status]);
  const lastSeenText =
    showLastSeen && lastSeenAt !== undefined
      ? status === 'offline'
        ? 'Offline'
        : formatSecondsAgo(lastSeenAt, nowMs)
      : null;

  return (
    <span
      className={`presence-badge is-${status}${compact ? ' is-compact' : ''}`}
      title={lastSeenText ? `${label} · ${lastSeenText}` : label}
    >
      <span className={`presence-dot is-${status}`} aria-hidden="true" />
      <span className="presence-label">{label}</span>
      {lastSeenText && status !== 'offline' && (
        <span className="presence-last-seen">· {lastSeenText}</span>
      )}
    </span>
  );
});
