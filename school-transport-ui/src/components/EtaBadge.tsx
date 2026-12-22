import {
  CheckCircleFilled,
  ClockCircleFilled,
  DisconnectOutlined,
} from '@ant-design/icons';
import { Tag, Tooltip } from 'antd';
import { memo } from 'react';
import { STALE_THRESHOLD_MS } from '../data/mockData';
import {
  computeEtaStatus,
  formatSecondsAgo,
  useT,
  useTransportStore,
} from '../store/useTransportStore';
import type { EtaStatus } from '../types/transport';

interface EtaBadgeProps {
  delayMinutes: number;
  lastPingAt: number;
  compact?: boolean;
  showPingAge?: boolean;
}

const STATUS_COLORS: Record<EtaStatus, string> = {
  on_time: 'success',
  delayed: 'error',
  stale: 'warning',
};

export const EtaBadge = memo(function EtaBadge({
  delayMinutes,
  lastPingAt,
  compact = false,
  showPingAge = false,
}: EtaBadgeProps) {
  const t = useT();
  const nowMs = useTransportStore((s) =>
    showPingAge
      ? Math.floor(s.nowMs / 2000) * 2000
      : Math.floor(s.nowMs / 5000) * 5000,
  );
  const status = computeEtaStatus(delayMinutes, lastPingAt, nowMs);
  const pingAge = formatSecondsAgo(lastPingAt, nowMs);
  const color = STATUS_COLORS[status];

  const icon =
    status === 'on_time' ? (
      <CheckCircleFilled />
    ) : status === 'delayed' ? (
      <ClockCircleFilled />
    ) : (
      <DisconnectOutlined />
    );

  let text = t('status.onTime');
  if (status === 'delayed') {
    text = compact
      ? `${t('common.delay')} (+${delayMinutes}m)`
      : `${t('status.delayed')} (+${delayMinutes}m)`;
  } else if (status === 'stale') {
    text = compact ? t('status.stale') : `${t('status.stale')} (${pingAge})`;
  } else if (status === 'on_time' && showPingAge) {
    text = `${t('status.onTime')} · ${pingAge}`;
  }

  const tooltipText =
    status === 'stale'
      ? `No GPS telemetry received for ${pingAge} (>${STALE_THRESHOLD_MS / 1000}s). Showing schedule-based fallback ETA.`
      : status === 'delayed'
        ? `Running +${delayMinutes} mins behind schedule · Last GPS ping ${pingAge}`
        : `Schedule variance ${delayMinutes >= 0 ? `+${delayMinutes}` : delayMinutes} min · Last GPS ping ${pingAge}`;

  return (
    <Tooltip title={tooltipText}>
      <Tag
        color={color}
        variant="filled"
        icon={icon}
        style={{
          marginInlineEnd: 0,
          fontWeight: 600,
          borderRadius: 999,
          paddingInline: compact ? 8 : 10,
          fontSize: compact ? 11 : 12,
          lineHeight: compact ? '20px' : '22px',
        }}
      >
        {text}
      </Tag>
    </Tooltip>
  );
});
