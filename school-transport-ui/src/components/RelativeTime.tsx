import { memo } from 'react';
import { formatSecondsAgo, useTransportStore } from '../store/useTransportStore';

interface RelativeTimeProps {
  timestamp: number;
  prefix?: string;
}

/** Isolated 1-second relative timestamp leaf so parent cards/tables avoid 1s re-renders. */
export const RelativeTime = memo(function RelativeTime({
  timestamp,
  prefix = '',
}: RelativeTimeProps) {
  const nowMs = useTransportStore((s) => s.nowMs);
  const text = formatSecondsAgo(timestamp, nowMs);
  return <>{prefix ? `${prefix}${text}` : text}</>;
});
