import {
  AlertOutlined,
  DashboardOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  Flex,
  Row,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo } from 'react';
import { AdminLayout } from '../components/AdminLayout';
import { SafetyScoreCard } from '../components/SafetyScoreCard';
import { SCHOOL_ZONE_SPEED_LIMIT_KMH } from '../data/mockData';
import { useT, useTransportStore } from '../store/useTransportStore';
import type { DriverSafetyRecord } from '../types/transport';

const { Title, Text } = Typography;

export function AdminSafetyAnalytics() {
  const t = useT();

  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const allBuses = useTransportStore((s) => s.buses);
  const allSafety = useTransportStore((s) => s.safetyRecords);

  const simulateOverspeed = useTransportStore((s) => s.simulateOverspeed);
  const clearBusOverspeed = useTransportStore((s) => s.clearBusOverspeed);
  const logDriverSafetyEvent = useTransportStore((s) => s.logDriverSafetyEvent);

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? schools[0],
    [schools, selectedSchoolId],
  );
  const buses = useMemo(
    () => allBuses.filter((b) => b.schoolId === activeSchool.id),
    [allBuses, activeSchool.id],
  );
  const safetyRecords = useMemo(
    () => allSafety.filter((r) => r.schoolId === activeSchool.id),
    [allSafety, activeSchool.id],
  );

  const busById = useMemo(() => {
    const map: Record<string, (typeof buses)[number]> = {};
    buses.forEach((b) => {
      map[b.id] = b;
    });
    return map;
  }, [buses]);

  const metrics = useMemo(() => {
    const avgScore =
      safetyRecords.length > 0
        ? Math.round(
            safetyRecords.reduce((acc, r) => acc + r.safetyScore, 0) /
              safetyRecords.length,
          )
        : 100;
    const activeOverspeed = buses.filter(
      (b) => b.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH,
    ).length;
    const harshTotal = safetyRecords.reduce(
      (acc, r) => acc + r.harshBrakingCount,
      0,
    );
    const devTotal = safetyRecords.reduce(
      (acc, r) => acc + r.routeDeviations,
      0,
    );
    return { avgScore, activeOverspeed, harshTotal, devTotal };
  }, [buses, safetyRecords]);

  const columns = useMemo<ColumnsType<DriverSafetyRecord>>(
    () => [
      {
        title: 'Bus & Driver',
        key: 'bus',
        render: (_, rec) => {
          const bus = busById[rec.busId];
          return (
            <div>
              <Space size={6}>
                <Tag color="blue" variant="filled">
                  {bus?.code ?? rec.busId}
                </Tag>
                <Text strong>{bus?.driverName ?? rec.driverId}</Text>
              </Space>
              <div>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  {rec.lastEventNote}
                </Text>
              </div>
            </div>
          );
        },
      },
      {
        title: 'Live Speed',
        key: 'speed',
        render: (_, rec) => {
          const bus = busById[rec.busId];
          const spd = bus?.speedKmh ?? 0;
          const over = spd > SCHOOL_ZONE_SPEED_LIMIT_KMH;
          return (
            <Space size={6}>
              <Tag color={over ? 'error' : 'success'} variant="filled">
                {spd} km/h
              </Tag>
              {over && (
                <Tag color="error" variant="solid">
                  Overspeed Alert
                </Tag>
              )}
            </Space>
          );
        },
      },
      {
        title: 'Overspeed Events',
        dataIndex: 'overspeedEvents',
        key: 'overspeedEvents',
      },
      {
        title: 'Harsh Braking',
        dataIndex: 'harshBrakingCount',
        key: 'harshBrakingCount',
      },
      {
        title: 'Deviations',
        dataIndex: 'routeDeviations',
        key: 'routeDeviations',
      },
      {
        title: 'Safety Score',
        dataIndex: 'safetyScore',
        key: 'safetyScore',
        render: (score: number) => (
          <Tag
            color={score >= 85 ? 'success' : score >= 70 ? 'warning' : 'error'}
            variant="filled"
            style={{ fontWeight: 700 }}
          >
            {score} / 100
          </Tag>
        ),
      },
      {
        title: 'Actions',
        key: 'actions',
        render: (_, rec) => {
          const bus = busById[rec.busId];
          const isOver = (bus?.speedKmh ?? 0) > SCHOOL_ZONE_SPEED_LIMIT_KMH;
          return isOver ? (
            <Button
              size="small"
              type="primary"
              onClick={() => clearBusOverspeed(rec.busId)}
            >
              Normalize
            </Button>
          ) : (
            <Button
              size="small"
              danger
              icon={<WarningOutlined />}
              onClick={() => simulateOverspeed(rec.busId, 52)}
            >
              Test &gt;40 km/h
            </Button>
          );
        },
      },
    ],
    [busById, simulateOverspeed, clearBusOverspeed],
  );

  return (
    <AdminLayout>
      <div className="admin-inner-container">
        <Flex
          justify="space-between"
          align="center"
          wrap="wrap"
          gap={12}
          style={{ marginBottom: 16 }}
        >
          <div>
            <Space size={8} wrap>
              <SafetyCertificateOutlined
                style={{ fontSize: 20, color: '#16a34a' }}
              />
              <Title level={4} style={{ margin: 0 }}>
                {t('safety.title')}
              </Title>
              <Tag color="purple" variant="filled">
                {t('demo.simulatedData')}
              </Tag>
            </Space>
            <div>
              <Text type="secondary" style={{ fontSize: 13 }}>
                {activeSchool.name} · {t('safety.overspeedLimit')}
              </Text>
            </div>
          </div>
        </Flex>

        <Alert
          type={metrics.activeOverspeed > 0 ? 'error' : 'info'}
          showIcon
          icon={metrics.activeOverspeed > 0 ? <AlertOutlined /> : <DashboardOutlined />}
          style={{ marginBottom: 16, borderRadius: 12 }}
          title={
            metrics.activeOverspeed > 0
              ? `${metrics.activeOverspeed} active bus(es) exceeding ${SCHOOL_ZONE_SPEED_LIMIT_KMH} km/h school zone limit`
              : `All monitored campus buses are within the ${SCHOOL_ZONE_SPEED_LIMIT_KMH} km/h school zone limit`
          }
          description="Scores and speed violations reflect Simulated Demo Data connected live to the Admin Control Tower map popup."
        />

        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          <Col xs={12} md={6}>
            <Card variant="borderless" className="elevated-card">
              <Statistic
                title="Fleet Avg Safety Score"
                value={metrics.avgScore}
                suffix="/ 100"
                styles={{
                  content: {
                    fontWeight: 700,
                    color: metrics.avgScore >= 85 ? '#16a34a' : '#d97706',
                  },
                }}
              />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card variant="borderless" className="elevated-card">
              <Statistic
                title="Active Overspeed (>40 km/h)"
                value={metrics.activeOverspeed}
                styles={{
                  content: {
                    fontWeight: 700,
                    color: metrics.activeOverspeed > 0 ? '#dc2626' : '#16a34a',
                  },
                }}
              />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card variant="borderless" className="elevated-card">
              <Statistic
                title="Simulated Harsh Braking"
                value={metrics.harshTotal}
                styles={{ content: { fontWeight: 700, color: '#d97706' } }}
              />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card variant="borderless" className="elevated-card">
              <Statistic
                title="Route Deviations"
                value={metrics.devTotal}
                styles={{ content: { fontWeight: 700, color: '#2563eb' } }}
              />
            </Card>
          </Col>
        </Row>

        <Row gutter={[14, 14]} style={{ marginBottom: 16 }}>
          {safetyRecords.map((rec) => {
            const bus = busById[rec.busId];
            if (!bus) return null;
            return (
              <Col xs={24} lg={12} key={rec.driverId}>
                <SafetyScoreCard
                  bus={bus}
                  record={rec}
                  onSimulateOverspeed={(id) => simulateOverspeed(id, 52)}
                  onClearOverspeed={clearBusOverspeed}
                  onLogHarshBraking={(id) =>
                    logDriverSafetyEvent(id, 'harsh_braking')
                  }
                  onLogDeviation={(id) => logDriverSafetyEvent(id, 'deviation')}
                />
              </Col>
            );
          })}
        </Row>

        <Card
          variant="borderless"
          className="elevated-card"
          title="Driver Safety Ledger (Simulated Demo Data)"
          styles={{ body: { padding: 14 } }}
        >
          <Table
            rowKey="busId"
            size="small"
            dataSource={safetyRecords}
            columns={columns}
            pagination={{ pageSize: 10 }}
          />
        </Card>
      </div>
    </AdminLayout>
  );
}
