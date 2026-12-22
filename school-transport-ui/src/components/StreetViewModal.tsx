import {
  CameraOutlined,
  ClockCircleOutlined,
  CompassOutlined,
  EnvironmentOutlined,
  ExportOutlined,
  RadarChartOutlined,
} from '@ant-design/icons';
import {
  Button,
  Descriptions,
  Flex,
  Modal,
  Segmented,
  Space,
  Tag,
  Typography,
} from 'antd';
import { memo, useState } from 'react';
import type { Coordinates } from '../types/transport';

const { Title, Text } = Typography;

const GOOGLE_MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() ??
  '';

export interface StreetViewTarget {
  kind: 'stop' | 'bus' | 'school' | 'point';
  busId?: string;
  driverName?: string;
  lastUpdatedAt?: number;
  title: string;
  subtitle?: string;
  coordinates: Coordinates;
  scheduledTime: string;
  geofenceStatus: string;
  geofenceColor: 'success' | 'processing' | 'warning' | 'default';
  speedKmh?: number;
  isOverspeed?: boolean;
}

interface StreetViewModalProps {
  target: StreetViewTarget | null;
  onClose: () => void;
}

export const StreetViewModal = memo(function StreetViewModal({
  target,
  onClose,
}: StreetViewModalProps) {
  const [heading, setHeading] = useState<number>(0);

  if (!target) return null;

  const { lat, lng } = target.coordinates;
  const externalStreetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
  const externalGoogleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  const embedStreetViewUrl = `https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(
    GOOGLE_MAPS_API_KEY,
  )}&location=${lat},${lng}&heading=${heading}&pitch=0&fov=80`;

  const hasApiKey = GOOGLE_MAPS_API_KEY.length > 0;

  return (
    <Modal
      open={Boolean(target)}
      onCancel={onClose}
      width={720}
      footer={
        <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {hasApiKey
              ? 'Google Street View Embed API active (VITE_GOOGLE_MAPS_API_KEY)'
              : 'Instant link works without an API key · Configure VITE_GOOGLE_MAPS_API_KEY for embedded 360°'}
          </Text>
          <Space wrap>
            <Button onClick={onClose}>Close</Button>
            <Button
              icon={<EnvironmentOutlined />}
              href={externalGoogleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open in Google Maps
            </Button>
            <Button
              type="primary"
              icon={<ExportOutlined />}
              href={externalStreetViewUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open in Google Maps Street View
            </Button>
          </Space>
        </Flex>
      }
      title={
        <Space size={8} wrap>
          <CameraOutlined style={{ color: '#2563eb' }} />
          <span>Street-Level 360° Inspection · {target.title}</span>
          <Tag color={target.geofenceColor} variant="filled">
            {target.geofenceStatus}
          </Tag>
        </Space>
      }
    >
      <Space orientation="vertical" size={14} style={{ width: '100%' }}>
        <Descriptions
          size="small"
          bordered
          column={{ xs: 1, sm: 3 }}
        >
          <Descriptions.Item
            label={
              <span>
                <EnvironmentOutlined /> Coordinates
              </span>
            }
          >
            <code>
              {lat.toFixed(5)}, {lng.toFixed(5)}
            </code>
          </Descriptions.Item>
          <Descriptions.Item
            label={
              <span>
                <ClockCircleOutlined /> Scheduled / ETA
              </span>
            }
          >
            <Text strong>{target.scheduledTime}</Text>
          </Descriptions.Item>
          <Descriptions.Item
            label={
              <span>
                <RadarChartOutlined /> Geofence Status
              </span>
            }
          >
            <Tag
              color={target.geofenceColor}
              variant="filled"
              style={{ marginInlineEnd: 0 }}
            >
              {target.geofenceStatus}
            </Tag>
          </Descriptions.Item>
        </Descriptions>

        {hasApiKey ? (
          <div>
            <Flex
              justify="space-between"
              align="center"
              style={{ marginBottom: 8 }}
            >
              <Text type="secondary" style={{ fontSize: 12 }}>
                <CompassOutlined /> Camera Heading
              </Text>
              <Segmented<number>
                size="small"
                value={heading}
                onChange={setHeading}
                options={[
                  { label: 'North (0°)', value: 0 },
                  { label: 'East (90°)', value: 90 },
                  { label: 'South (180°)', value: 180 },
                  { label: 'West (270°)', value: 270 },
                ]}
              />
            </Flex>
            <div className="streetview-embed-frame">
              <iframe
                title={`Google Street View for ${target.title}`}
                src={embedStreetViewUrl}
                width="100%"
                height="340"
                style={{ border: 0, display: 'block' }}
                loading="lazy"
                sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
                allowFullScreen
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        ) : (
          <div className="streetview-fallback-card">
            <div className="streetview-fallback-horizon" aria-hidden="true">
              <div className="streetview-panorama-ring">360°</div>
              <div className="streetview-road-perspective" />
            </div>

            <div className="streetview-fallback-content">
              <Tag color="blue" variant="solid">
                GROUND-LEVEL STREET VIEW PREVIEW
              </Tag>
              <Title level={4} style={{ margin: '8px 0 4px', color: '#f8fafc' }}>
                {target.title}
              </Title>
              <Text style={{ color: '#cbd5e1', fontSize: 13 }}>
                {target.subtitle ??
                  `Inspect road width, safe student boarding bay, and traffic visibility at ${lat.toFixed(
                    5,
                  )}, ${lng.toFixed(5)}.`}
              </Text>

              <Space
                wrap
                size={10}
                style={{ marginTop: 16, justifyContent: 'center' }}
              >
                <Button
                  type="primary"
                  size="large"
                  icon={<ExportOutlined />}
                  href={externalStreetViewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Real Google Street View
                </Button>
              </Space>

              <div style={{ marginTop: 14 }}>
                <Text style={{ color: '#94a3b8', fontSize: 11 }}>
                  No <code>VITE_GOOGLE_MAPS_API_KEY</code> configured in{' '}
                  <code>.env</code> — using instant zero-key 360° panorama launch
                  fallback.
                </Text>
              </div>
            </div>
          </div>
        )}
      </Space>
    </Modal>
  );
});
