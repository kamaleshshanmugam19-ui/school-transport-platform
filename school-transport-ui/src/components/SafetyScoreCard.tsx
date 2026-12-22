import {
  AlertOutlined,
  CompassOutlined,
  DashboardOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Button, Card, Flex, Progress, Space, Tag, Typography } from 'antd';
import { memo } from 'react';
import { SCHOOL_ZONE_SPEED_LIMIT_KMH } from '../data/mockData';
import { useT } from '../store/useTransportStore';
import type { Bus, DriverSafetyRecord } from '../types/transport';

const { Text } = Typography;

function renderCompactScore(percent?: number) {
  return <span style={{ fontSize: 13, fontWeight: 700 }}>{percent ?? 0}</span>;
}

function renderFullScore(percent?: number) {
  return <span style={{ fontSize: 15, fontWeight: 700 }}>{percent ?? 0}</span>;
}

interface SafetyScoreCardProps {
  bus: Bus;
  record: DriverSafetyRecord;
  compact?: boolean;
  onSimulateOverspeed?: (busId: string) => void;
  onClearOverspeed?: (busId: string) => void;
  onLogHarshBraking?: (busId: string) => void;
  onLogDeviation?: (busId: string) => void;
}

export const SafetyScoreCard = memo(function SafetyScoreCard({
  bus,
  record,
  compact = false,
  onSimulateOverspeed,
  onClearOverspeed,
  onLogHarshBraking,
  onLogDeviation,
}: SafetyScoreCardProps) {
  const t = useT();
  const isOverspeed = bus.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH;
  const scoreColor =
    record.safetyScore >= 85
      ? '#16a34a'
      : record.safetyScore >= 70
        ? '#d97706'
        : '#dc2626';

  return (
    <Card
      size="small"
      variant="borderless"
      className="elevated-card"
      styles={{ body: { padding: compact ? 12 : 16 } }}
    >
      <Flex justify="space-between" align="flex-start" gap={12}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <Space size={6} wrap>
            <SafetyCertificateOutlined style={{ color: scoreColor }} />
            <Text strong>{bus.driverName}</Text>
            <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
              {bus.code}
            </Tag>
            <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0 }}>
              {t('demo.simulatedData')}
            </Tag>
          </Space>

          <div style={{ marginTop: 4 }}>
            <Space size={8} wrap>
              <Tag
                color={isOverspeed ? 'error' : 'success'}
                variant={isOverspeed ? 'solid' : 'filled'}
                icon={<DashboardOutlined />}
                style={{ marginInlineEnd: 0 }}
              >
                {bus.speedKmh} km/h
              </Tag>
              {isOverspeed && (
                <Tag
                  color="error"
                  variant="solid"
                  icon={<AlertOutlined />}
                  style={{ marginInlineEnd: 0 }}
                >
                  {t('admin.overspeedAlert')}
                </Tag>
              )}
            </Space>
          </div>
        </div>

        <div style={{ textAlign: 'center', flexShrink: 0 }}>
          <Progress
            type="dashboard"
            percent={record.safetyScore}
            size={compact ? 56 : 68}
            strokeColor={scoreColor}
            format={compact ? renderCompactScore : renderFullScore}
          />
          <div>
            <Text type="secondary" style={{ fontSize: 10 }}>
              {t('safety.scoreLabel')} (0–100)
            </Text>
          </div>
        </div>
      </Flex>

      <div className="safety-metrics-row" style={{ marginTop: 10 }}>
        <Tag color={record.overspeedEvents > 0 ? 'error' : 'default'}>
          Overspeed (&gt;40 km/h): {record.overspeedEvents}
        </Tag>
        <Tag color={record.harshBrakingCount > 1 ? 'warning' : 'default'}>
          Harsh Braking: {record.harshBrakingCount}
        </Tag>
        <Tag color={record.routeDeviations > 0 ? 'warning' : 'default'}>
          <CompassOutlined /> Deviations: {record.routeDeviations}
        </Tag>
      </div>

      {!compact && (
        <>
          <div style={{ marginTop: 8 }}>
            <Text type="secondary" style={{ fontSize: 11 }}>
              Max recorded: {record.maxRecordedSpeedKmh} km/h · {record.lastEventNote}
            </Text>
          </div>
          <Flex gap={6} wrap="wrap" style={{ marginTop: 10 }}>
            {!isOverspeed ? (
              <Button
                size="small"
                danger
                icon={<WarningOutlined />}
                onClick={() => onSimulateOverspeed?.(bus.id)}
              >
                Simulate Overspeed (52 km/h)
              </Button>
            ) : (
              <Button
                size="small"
                type="primary"
                onClick={() => onClearOverspeed?.(bus.id)}
              >
                Clear Overspeed
              </Button>
            )}
            <Button size="small" onClick={() => onLogHarshBraking?.(bus.id)}>
              + Harsh Braking
            </Button>
            <Button size="small" onClick={() => onLogDeviation?.(bus.id)}>
              + Route Deviation
            </Button>
          </Flex>
        </>
      )}
    </Card>
  );
});
