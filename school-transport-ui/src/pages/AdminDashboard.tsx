import {
  AlertOutlined,
  ArrowRightOutlined,
  AuditOutlined,
  BellOutlined,
  CarOutlined,
  CheckCircleOutlined,
  CloudOutlined,
  ControlOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  DollarOutlined,
  DownloadOutlined,
  FullscreenOutlined,
  HeartOutlined,
  NodeIndexOutlined,
  QrcodeOutlined,
  RadarChartOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import {
  App as AntdApp,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Progress,
  Row,
  Segmented,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AdminLayout } from '../components/AdminLayout';
import { BackendHealthBadge } from '../components/BackendHealthBadge';
import { MapBusSearchBar } from '../components/MapBusSearchBar';
import { MapCanvas } from '../components/MapCanvas';
import { DigitalReceiptModal } from '../components/RazorpayCheckoutModal';
import { RelativeTime } from '../components/RelativeTime';
import { formatAttendanceClock } from '../utils/qrAttendance';
import {
  DELAY_THRESHOLD_MIN,
  FUEL_PRICE_INR_PER_LITER,
  SCHOOL_ZONE_SPEED_LIMIT_KMH,
} from '../data/mockData';
import { isFirebaseConfigured } from '../lib/firebase';
import {
  computeLocalMaintenanceFallback,
  getMaintenancePredictionWithFallback,
  type MaintenancePredictionResult,
} from '../services/aiAnalyticsService';
import { subscribeToBusLocation } from '../services/transportService';
import {
  computeDriverPresence,
  computeEtaStatus,
  useT,
  useTransportStore,
} from '../store/useTransportStore';
import type {
  Alert,
  AttendanceLogRecord,
  Bus,
  DeletionRequest,
  PaymentRecord,
} from '../types/transport';

const { Title, Text } = Typography;

interface PriorityItem {
  id: string;
  kind: 'sos' | 'delay' | 'safety' | 'stale' | 'privacy';
  title: string;
  detail: string;
  timestamp: number;
  severity: 'error' | 'warning' | 'info';
  busId?: string;
  viewRoute: string;
  alertObj?: Alert;
  deletionObj?: DeletionRequest;
}

const DashboardKpiTile = memo(function DashboardKpiTile({
  icon,
  accent,
  label,
  value,
  subContent,
}: {
  icon: React.ReactNode;
  accent: string;
  label: string;
  value: React.ReactNode;
  subContent: React.ReactNode;
}) {
  return (
    <Card
      size="small"
      variant="borderless"
      className="dash-kpi-card elevated-card"
      styles={{ body: { padding: 14 } }}
    >
      <Flex align="flex-start" justify="space-between" gap={8}>
        <div style={{ minWidth: 0 }}>
          <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
            {label}
          </Text>
          <div className="dash-kpi-value">{value}</div>
        </div>
        <div
          className="dash-kpi-icon"
          style={{
            background: `${accent}18`,
            color: accent,
          }}
        >
          {icon}
        </div>
      </Flex>
      <div className="dash-kpi-sub">{subContent}</div>
    </Card>
  );
});

export const AdminDashboard = memo(function AdminDashboard() {
  const t = useT();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();
  const [seedingData, setSeedingData] = useState(false);

  const handleSeedSampleData = useCallback(async () => {
    if (!import.meta.env.DEV) return;
    setSeedingData(true);
    try {
      const { seedTransportData } = await import('../services/seedData');
      const summary = await seedTransportData();
      void message.success(
        `Seeded Firebase data (${summary.locations} locations, ${summary.buses} buses, ${summary.routes} routes, ${summary.attendance} attendance).`,
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to seed sample Firebase data.';
      void message.error(msg);
    } finally {
      setSeedingData(false);
    }
  }, [message]);

  const session = useTransportStore((s) => s.session);
  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const allBuses = useTransportStore((s) => s.buses);
  const allStops = useTransportStore((s) => s.stops);
  const allStudents = useTransportStore((s) => s.students);
  const trips = useTransportStore((s) => s.trips);
  const allAlerts = useTransportStore((s) => s.alerts);
  const allPayments = useTransportStore((s) => s.payments);
  const allSafetyRecords = useTransportStore((s) => s.safetyRecords);
  const allDeletions = useTransportStore((s) => s.deletionRequests);
  const geofenceNotifications = useTransportStore(
    (s) => s.geofenceNotifications,
  );
  const attendanceLogs = useTransportStore((s) => s.attendanceLogs);
  const accessLogs = useTransportStore((s) => s.accessLogs);
  const selectedAdminBusId = useTransportStore((s) => s.selectedAdminBusId);
  const statusNowMs = useTransportStore(
    (s) => Math.floor(s.nowMs / 5000) * 5000,
  );

  const setSelectedAdminBus = useTransportStore((s) => s.setSelectedAdminBus);
  const acknowledgeAlert = useTransportStore((s) => s.acknowledgeAlert);
  const acknowledgeAllAlerts = useTransportStore(
    (s) => s.acknowledgeAllAlerts,
  );
  const approveAndPurgeDeletionRequest = useTransportStore(
    (s) => s.approveAndPurgeDeletionRequest,
  );
  const applyRemoteBusLocation = useTransportStore(
    (s) => s.applyRemoteBusLocation,
  );
  const [mapFocusTrigger, setMapFocusTrigger] = useState(0);
  const [mapClearTrigger, setMapClearTrigger] = useState(0);
  const [mapRecenterTrigger, setMapRecenterTrigger] = useState(0);
  const [attendanceFilter, setAttendanceFilter] = useState<
    'all' | 'boarded' | 'dropped_off'
  >('all');
  const [selectedReceipt, setSelectedReceipt] = useState<PaymentRecord | null>(
    null,
  );
  const [remoteMaintenance, setRemoteMaintenance] =
    useState<MaintenancePredictionResult | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !selectedAdminBusId) return undefined;
    return subscribeToBusLocation(
      selectedAdminBusId,
      (loc) => {
        if (loc) applyRemoteBusLocation(loc);
      },
      () => {},
    );
  }, [selectedAdminBusId, applyRemoteBusLocation]);

  const handleSearchSelectBus = useCallback(
    (bus: Bus) => {
      setSelectedAdminBus(bus.id);
      setMapFocusTrigger((n) => n + 1);
    },
    [setSelectedAdminBus],
  );

  const handleSearchClear = useCallback(() => {
    setSelectedAdminBus(null);
    setMapClearTrigger((n) => n + 1);
    setMapRecenterTrigger((n) => n + 1);
  }, [setSelectedAdminBus]);

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? schools[0],
    [schools, selectedSchoolId],
  );
  const buses = useMemo(
    () => allBuses.filter((b) => b.schoolId === activeSchool.id),
    [allBuses, activeSchool.id],
  );

  const leadBus = useMemo(
    () =>
      (selectedAdminBusId
        ? buses.find((b) => b.id === selectedAdminBusId)
        : undefined) ??
      buses[0] ??
      null,
    [buses, selectedAdminBusId],
  );
  const leadBusSnapshotRef = useRef(buses);
  useEffect(() => {
    leadBusSnapshotRef.current = buses;
  }, [buses]);

  const leadBusId = leadBus?.id ?? null;
  useEffect(() => {
    if (!leadBusId) return undefined;
    const snapBus = leadBusSnapshotRef.current.find((b) => b.id === leadBusId);
    if (!snapBus) return undefined;
    const controller = new AbortController();
    void getMaintenancePredictionWithFallback(snapBus, controller.signal).then(
      (res) => {
        if (!controller.signal.aborted) {
          setRemoteMaintenance(res);
        }
      },
    );
    return () => controller.abort();
  }, [leadBusId]);

  const leadMaintenance = useMemo<MaintenancePredictionResult | null>(() => {
    if (!leadBus) return null;
    if (remoteMaintenance && remoteMaintenance.busId === leadBus.id) {
      return remoteMaintenance;
    }
    return {
      busId: leadBus.id,
      source: 'fallback',
      prediction: computeLocalMaintenanceFallback(leadBus),
    };
  }, [leadBus, remoteMaintenance]);
  const stops = useMemo(
    () => allStops.filter((s) => s.schoolId === activeSchool.id),
    [allStops, activeSchool.id],
  );
  const students = useMemo(
    () => allStudents.filter((s) => s.schoolId === activeSchool.id),
    [allStudents, activeSchool.id],
  );
  const alerts = useMemo(
    () => allAlerts.filter((a) => a.schoolId === activeSchool.id),
    [allAlerts, activeSchool.id],
  );
  const payments = useMemo(
    () => allPayments.filter((p) => p.schoolId === activeSchool.id),
    [allPayments, activeSchool.id],
  );
  const safetyRecords = useMemo(
    () => allSafetyRecords.filter((r) => r.schoolId === activeSchool.id),
    [allSafetyRecords, activeSchool.id],
  );
  const pendingDeletions = useMemo(
    () =>
      allDeletions.filter(
        (d) => d.schoolId === activeSchool.id && d.status === 'pending',
      ),
    [allDeletions, activeSchool.id],
  );

  const recentPaidReceipts = useMemo(
    () =>
      payments
        .filter((p) => p.status === 'paid')
        .sort((a, b) => (b.paidAt ?? 0) - (a.paidAt ?? 0))
        .slice(0, 3),
    [payments],
  );

  const metrics = useMemo(() => {
    const presenceCounts = { active: 0, online: 0, stale: 0, offline: 0 };
    let onTimeCount = 0;
    let delayedCount = 0;
    let overspeedCount = 0;
    let totalSavedKm = 0;
    let totalFuelSavedL = 0;
    let totalCo2SavedKg = 0;

    buses.forEach((b) => {
      const p = computeDriverPresence(
        b.driverStatus,
        b.lastSeenAt,
        trips[b.id]?.status,
        statusNowMs,
      );
      presenceCounts[p] += 1;

      if (
        computeEtaStatus(b.delayMinutes, b.lastPingAt, statusNowMs) ===
        'on_time'
      ) {
        onTimeCount += 1;
      }
      if (b.delayMinutes > DELAY_THRESHOLD_MIN) {
        delayedCount += 1;
      }
      if (b.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH) {
        overspeedCount += 1;
      }
      totalSavedKm += Math.max(
        0,
        b.naiveMetrics.distanceKm - b.optimisedMetrics.distanceKm,
      );
      totalFuelSavedL += Math.max(
        0,
        b.naiveMetrics.fuelLiters - b.optimisedMetrics.fuelLiters,
      );
      totalCo2SavedKg += Math.max(
        0,
        b.naiveMetrics.co2Kg - b.optimisedMetrics.co2Kg,
      );
    });

    const boardedStudents = students.filter(
      (s) => s.boardingStatus === 'boarded' || s.boardingStatus === 'dropped_off',
    ).length;
    const skippedStudents = students.filter(
      (s) => s.leaveRequest?.isAbsentToday,
    ).length;

    const onTimeRatePct =
      buses.length > 0 ? Math.round((onTimeCount / buses.length) * 100) : 100;

    let paidInr = 0;
    let pendingInr = 0;
    let overdueInr = 0;
    payments.forEach((p) => {
      if (p.status === 'paid') paidInr += p.amountInr;
      else if (p.status === 'pending') pendingInr += p.amountInr;
      else overdueInr += p.amountInr;
    });
    const totalFeePool = paidInr + pendingInr + overdueInr;
    const feeCollectionPct =
      totalFeePool > 0 ? Math.round((paidInr / totalFeePool) * 100) : 100;

    const avgSafety =
      safetyRecords.length > 0
        ? safetyRecords.reduce((acc, r) => acc + r.safetyScore, 0) /
          safetyRecords.length
        : 92;
    const onlineRatioPct =
      buses.length > 0
        ? ((presenceCounts.active + presenceCounts.online) / buses.length) * 100
        : 100;
    const fleetHealthPct = Math.round(
      avgSafety * 0.6 + onlineRatioPct * 0.25 + onTimeRatePct * 0.15,
    );

    const monthlyFuelSavingsInr = Math.round(
      totalFuelSavedL * 2 * 22 * FUEL_PRICE_INR_PER_LITER,
    );

    return {
      presenceCounts,
      boardedStudents,
      skippedStudents,
      onTimeRatePct,
      delayedCount,
      overspeedCount,
      paidInr,
      pendingInr,
      overdueInr,
      pendingTotalInr: pendingInr + overdueInr,
      feeCollectionPct,
      savedKm: Number(totalSavedKm.toFixed(1)),
      fuelSavedL: Number(totalFuelSavedL.toFixed(1)),
      co2SavedKg: Number(totalCo2SavedKg.toFixed(1)),
      monthlyFuelSavingsInr,
      fleetHealthPct,
      serviceDueCount: delayedCount > 0 || overspeedCount > 0 ? 1 : 0,
    };
  }, [buses, students, trips, payments, safetyRecords, statusNowMs]);

  const priorityItems = useMemo<PriorityItem[]>(() => {
    const items: PriorityItem[] = [];

    alerts
      .filter(
        (a) =>
          !a.acknowledged &&
          (a.category === 'breakdown' ||
            a.category === 'delay' ||
            a.category === 'overspeed' ||
            a.category === 'anomaly' ||
            a.category === 'stale'),
      )
      .forEach((a) => {
        const kind: PriorityItem['kind'] =
          a.category === 'breakdown'
            ? 'sos'
            : a.category === 'delay'
              ? 'delay'
              : a.category === 'stale'
                ? 'stale'
                : 'safety';
        items.push({
          id: a.id,
          kind,
          title: a.title,
          detail: a.detail,
          timestamp: a.timestamp,
          severity: a.severity,
          busId: a.busId,
          viewRoute:
            a.category === 'overspeed' || a.category === 'anomaly'
              ? '/admin/safety'
              : a.category === 'breakdown'
                ? '/admin/ai-optimisation'
                : '/admin/control-tower',
          alertObj: a,
        });
      });

    pendingDeletions.forEach((req) => {
      items.push({
        id: `priv-${req.id}`,
        kind: 'privacy',
        title: `Privacy Deletion Request · ${req.studentName}`,
        detail: `${req.parentName} (${req.busCode}): ${req.reason}`,
        timestamp: req.requestedAt,
        severity: 'warning',
        busId: req.busId,
        viewRoute: '/admin/fleet?tab=students',
        deletionObj: req,
      });
    });

    const weight = { sos: 0, delay: 1, safety: 2, stale: 3, privacy: 4 };
    return items.sort(
      (a, b) => weight[a.kind] - weight[b.kind] || b.timestamp - a.timestamp,
    );
  }, [alerts, pendingDeletions]);

  const handleExportOperationsReport = useCallback(() => {
    const header = [
      'Campus',
      'Bus Code',
      'Driver',
      'Delay (min)',
      'Speed (km/h)',
      'OR-Tools Distance Saved (km)',
    ].join(',');
    const rows = buses.map((b) =>
      [
        `"${activeSchool.shortName}"`,
        b.code,
        `"${b.driverName}"`,
        b.delayMinutes,
        b.speedKmh,
        (b.naiveMetrics.distanceKm - b.optimisedMetrics.distanceKm).toFixed(1),
      ].join(','),
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `fleet-overview-${activeSchool.code}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    void message.success(`Exported overview report for ${activeSchool.shortName}.`);
  }, [buses, activeSchool, message]);

  const handleViewPriority = useCallback(
    (item: PriorityItem) => {
      if (item.busId) {
        setSelectedAdminBus(item.busId);
      }
      navigate(item.viewRoute);
    },
    [setSelectedAdminBus, navigate],
  );

  const dateWeatherLabel = useMemo(() => {
    const d = new Date(statusNowMs);
    const formatted = d.toLocaleDateString('en-IN', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return `${formatted} · 26°C Clear (Bengaluru)`;
  }, [statusNowMs]);

  const recentAuditLogs = useMemo(() => accessLogs.slice(0, 5), [accessLogs]);

  const busCodeById = useMemo(() => {
    const map = new Map<string, string>();
    allBuses.forEach((b) => map.set(b.id, b.code));
    return map;
  }, [allBuses]);

  const filteredAttendanceLogs = useMemo(() => {
    const schoolBusIds = new Set(buses.map((b) => b.id));
    return attendanceLogs.filter((item) => {
      if (attendanceFilter !== 'all' && item.status !== attendanceFilter) {
        return false;
      }
      if (!item.busId) return true;
      // Show logs matching active campus OR external Firebase seed/scan buses (e.g., BUS-01)
      return (
        schoolBusIds.has(item.busId) || !allBuses.some((b) => b.id === item.busId)
      );
    });
  }, [attendanceLogs, attendanceFilter, buses, allBuses]);

  const filteredGeofenceNotifications = useMemo(() => {
    const schoolBusIds = new Set(buses.map((b) => b.id));
    return geofenceNotifications.filter(
      (n) =>
        !n.busId ||
        schoolBusIds.has(n.busId) ||
        !allBuses.some((b) => b.id === n.busId),
    );
  }, [geofenceNotifications, buses, allBuses]);

  const attendanceColumns = useMemo<ColumnsType<AttendanceLogRecord>>(
    () => [
      {
        title: t('parent.child'),
        key: 'student',
        render: (_, rec) => (
          <div>
            <Text strong style={{ fontSize: 12 }}>
              {rec.studentName}
            </Text>
            <div>
              <Tag
                color="cyan"
                variant="filled"
                style={{ fontSize: 10, marginInlineEnd: 0 }}
              >
                {rec.studentId}
              </Tag>
            </div>
          </div>
        ),
      },
      {
        title: 'Bus / Stop',
        key: 'busStop',
        render: (_, rec) => (
          <div>
            <Tag
              color="blue"
              variant="filled"
              style={{ fontSize: 11, marginInlineEnd: 0 }}
            >
              {busCodeById.get(rec.busId) ?? rec.busId}
            </Tag>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {rec.stopName}
              </Text>
            </div>
          </div>
        ),
      },
      {
        title: 'Status',
        dataIndex: 'status',
        key: 'status',
        width: 130,
        render: (status: AttendanceLogRecord['status']) => (
          <Tag
            color={
              status === 'boarded'
                ? 'processing'
                : status === 'dropped_off'
                  ? 'success'
                  : status === 'absent'
                    ? 'error'
                    : 'default'
            }
            variant="filled"
            style={{ marginInlineEnd: 0 }}
          >
            {status === 'boarded'
              ? t('status.boarded')
              : status === 'dropped_off'
                ? t('status.droppedOff')
                : status === 'absent'
                  ? t('status.absent')
                  : t('status.waiting')}
          </Tag>
        ),
      },
      {
        title: t('qr.markedBy'),
        key: 'markedBy',
        render: (_, rec) => (
          <div>
            <Text style={{ fontSize: 12 }}>
              {rec.markedByName ?? rec.markedBy}
            </Text>
            <div>
              <Space size={4}>
                <Tag
                  color={rec.source === 'qr_scan' ? 'purple' : 'default'}
                  variant="filled"
                  style={{ fontSize: 10, marginInlineEnd: 0 }}
                >
                  {rec.source === 'qr_scan'
                    ? 'QR SCAN'
                    : rec.source === 'seed'
                      ? 'SEED'
                      : 'MANUAL'}
                </Tag>
                <Text type="secondary" style={{ fontSize: 10 }}>
                  {rec.markedBy}
                </Text>
              </Space>
            </div>
          </div>
        ),
      },
      {
        title: t('qr.lastAttendanceUpdate'),
        dataIndex: 'timestamp',
        key: 'timestamp',
        width: 165,
        render: (ts: number) => (
          <div>
            <Text strong style={{ fontSize: 12 }}>
              {formatAttendanceClock(ts)}
            </Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                <RelativeTime timestamp={ts} />
              </Text>
            </div>
          </div>
        ),
      },
    ],
    [busCodeById, t],
  );

  return (
    <AdminLayout>
      <div className="dashboard-page-container">
        {/* Top Welcome Banner */}
        <Card
          variant="borderless"
          className="dashboard-welcome-card elevated-card"
          styles={{ body: { padding: '18px 20px' } }}
        >
          <Flex
            align="center"
            justify="space-between"
            wrap="wrap"
            gap={14}
          >
            <div>
              <Space size={8} wrap>
                <Tag color="geekblue" variant="filled" style={{ marginInlineEnd: 0 }}>
                  {activeSchool.name}
                </Tag>
                <Tag
                  color="cyan"
                  variant="filled"
                  icon={<CloudOutlined />}
                  style={{ marginInlineEnd: 0 }}
                >
                  {dateWeatherLabel}
                </Tag>
                <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0 }}>
                  {t('demo.simulatedData')}
                </Tag>
                <BackendHealthBadge />
              </Space>

              <Title level={3} style={{ margin: '8px 0 2px' }}>
                {t('admin.welcomeBack')}, {session?.name ?? 'Meenakshi Sundaram'}
              </Title>
              <Text type="secondary" style={{ fontSize: 13 }}>
                Campus transport summary: {metrics.presenceCounts.active} active trips ·{' '}
                {metrics.boardedStudents}/{students.length} students boarded ·{' '}
                {priorityItems.length} priority items requiring attention.
              </Text>
            </div>

            <Space size={8} wrap>
              <Button
                type="primary"
                icon={<ControlOutlined />}
                onClick={() => navigate('/admin/control-tower')}
              >
                {t('admin.openControlTower')}
              </Button>
              <Button
                icon={<UserAddOutlined />}
                onClick={() =>
                  navigate('/admin/fleet?tab=students&action=add-student')
                }
              >
                {t('admin.addStudent')}
              </Button>
              <Button
                icon={<DownloadOutlined />}
                onClick={handleExportOperationsReport}
              >
                {t('admin.exportReport')}
              </Button>
              {import.meta.env.DEV && (
                <Button
                  type="dashed"
                  icon={<DatabaseOutlined />}
                  loading={seedingData}
                  onClick={() => void handleSeedSampleData()}
                >
                  {t('admin.seedSampleData')}
                </Button>
              )}
            </Space>
          </Flex>
        </Card>

        {/* 5 Compact Glassmorphism KPI Cards */}
        <div className="dash-kpi-grid">
          <DashboardKpiTile
            icon={<CarOutlined />}
            accent="#2563eb"
            label={t('admin.totalBuses')}
            value={
              <span>
                {buses.length}{' '}
                <Text type="secondary" style={{ fontSize: 12, fontWeight: 500 }}>
                  fleet units
                </Text>
              </span>
            }
            subContent={
              <div className="dash-presence-dots">
                <span className="dash-dot-item">
                  <span className="presence-dot is-active" />
                  {metrics.presenceCounts.active} {t('presence.active')}
                </span>
                <span className="dash-dot-item">
                  <span className="presence-dot is-online" />
                  {metrics.presenceCounts.online} {t('presence.online')}
                </span>
                <span className="dash-dot-item">
                  <span className="presence-dot is-stale" />
                  {metrics.presenceCounts.stale} {t('presence.stale')}
                </span>
                <span className="dash-dot-item">
                  <span className="presence-dot is-offline" />
                  {metrics.presenceCounts.offline} {t('presence.offline')}
                </span>
              </div>
            }
          />

          <DashboardKpiTile
            icon={<TeamOutlined />}
            accent="#0d9488"
            label={t('admin.totalStudents')}
            value={
              <span>
                {students.length}{' '}
                <Text type="secondary" style={{ fontSize: 12, fontWeight: 500 }}>
                  · {metrics.boardedStudents} QR Boarded
                </Text>
              </span>
            }
            subContent={
              <Space size={6} wrap>
                <Tag color="success" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {Math.round(
                    (metrics.boardedStudents / Math.max(1, students.length)) * 100,
                  )}
                  % check-in
                </Tag>
                <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {metrics.skippedStudents} {t('admin.skippedToday')}
                </Tag>
              </Space>
            }
          />

          <DashboardKpiTile
            icon={<ThunderboltOutlined />}
            accent={metrics.delayedCount > 0 ? '#d97706' : '#16a34a'}
            label={t('admin.onTimeRate')}
            value={
              <span
                style={{
                  color: metrics.onTimeRatePct >= 80 ? '#16a34a' : '#d97706',
                }}
              >
                {metrics.onTimeRatePct}%
              </span>
            }
            subContent={
              <Space size={6} wrap>
                <Tag
                  color={metrics.delayedCount > 0 ? 'error' : 'success'}
                  variant="filled"
                  style={{ marginInlineEnd: 0, fontSize: 11 }}
                >
                  {metrics.delayedCount} delays &gt;5 min
                </Tag>
                {metrics.overspeedCount > 0 && (
                  <Tag color="error" variant="solid" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                    {metrics.overspeedCount} overspeed
                  </Tag>
                )}
              </Space>
            }
          />

          <DashboardKpiTile
            icon={<DollarOutlined />}
            accent="#1677ff"
            label="Fees Collected vs Pending"
            value={
              <span>
                ₹{metrics.paidInr.toLocaleString('en-IN')}{' '}
                <Text
                  type="warning"
                  style={{ fontSize: 12, fontWeight: 600 }}
                >
                  / ₹{metrics.pendingTotalInr.toLocaleString('en-IN')} due
                </Text>
              </span>
            }
            subContent={
              <Space size={6}>
                <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {metrics.feeCollectionPct}% collected
                </Tag>
                <Link to="/admin/payments" style={{ fontSize: 11 }}>
                  View ledger <ArrowRightOutlined />
                </Link>
              </Space>
            }
          />

          <DashboardKpiTile
            icon={<HeartOutlined />}
            accent="#7c3aed"
            label={t('admin.aiDistanceSaved')}
            value={
              <span>
                -{metrics.savedKm} km{' '}
                <Text type="success" style={{ fontSize: 12, fontWeight: 600 }}>
                  · {metrics.fleetHealthPct}% Health
                </Text>
              </span>
            }
            subContent={
              <Space size={6}>
                <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {t('demo.simulatedData')}
                </Tag>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  OR-Tools active
                </Text>
              </Space>
            }
          />
        </div>

        {/* Split Main Row: 60% Live Fleet Mini-Map + 40% Priority Action Center */}
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={14}>
            <Card
              variant="borderless"
              className="elevated-card"
              title={
                <Space size={8} wrap>
                  <ControlOutlined style={{ color: '#1677ff' }} />
                  <span>Live Fleet Mini-Map · {activeSchool.shortName}</span>
                  <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0 }}>
                    {t('demo.simulatedData')}
                  </Tag>
                </Space>
              }
              extra={
                <Button
                  type="primary"
                  size="small"
                  icon={<FullscreenOutlined />}
                  onClick={() => navigate('/admin/control-tower')}
                >
                  {t('admin.expandFullScreen')}
                </Button>
              }
              styles={{ body: { padding: 12 } }}
            >
              <div style={{ marginBottom: 10 }}>
                <MapBusSearchBar
                  buses={buses}
                  selectedBusId={selectedAdminBusId}
                  onSelectBus={handleSearchSelectBus}
                  onClear={handleSearchClear}
                />
              </div>
              <MapCanvas
                buses={buses}
                stops={stops}
                selectedBusId={selectedAdminBusId}
                focusBusTrigger={mapFocusTrigger}
                clearInspectTrigger={mapClearTrigger}
                recenterTrigger={mapRecenterTrigger}
                compareMode="both"
                onSelectBus={setSelectedAdminBus}
                schoolLocation={activeSchool.coordinates}
                schoolLabel={activeSchool.shortName}
                height={372}
                fitPadding={44}
                toolbarVariant="admin"
              />
            </Card>
          </Col>

          <Col xs={24} lg={10}>
            <Card
              variant="borderless"
              className="elevated-card"
              style={{ height: '100%' }}
              title={
                <Space size={8}>
                  <AlertOutlined style={{ color: '#ef4444' }} />
                  <span>{t('admin.priorityActionCenter')}</span>
                  <Tag
                    color={priorityItems.length > 0 ? 'error' : 'success'}
                    variant="filled"
                    style={{ marginInlineEnd: 0 }}
                  >
                    {priorityItems.length}
                  </Tag>
                </Space>
              }
              extra={
                priorityItems.some((i) => i.alertObj) && (
                  <Button size="small" type="link" onClick={acknowledgeAllAlerts}>
                    Clear alerts
                  </Button>
                )
              }
              styles={{ body: { padding: 14 } }}
            >
              {priorityItems.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="All SOS, delay, deviation, and privacy queues are clear."
                />
              ) : (
                <div className="dash-priority-list">
                  <Space
                    orientation="vertical"
                    size={8}
                    style={{ width: '100%' }}
                  >
                    {priorityItems.map((item) => {
                      const badgeColor =
                        item.kind === 'sos'
                          ? 'error'
                          : item.kind === 'delay'
                            ? 'warning'
                            : item.kind === 'safety'
                              ? 'magenta'
                              : item.kind === 'stale'
                                ? 'gold'
                                : 'purple';
                      const kindLabel =
                        item.kind === 'sos'
                          ? 'SOS / BREAKDOWN'
                          : item.kind === 'delay'
                            ? 'DELAY >5 MIN'
                            : item.kind === 'safety'
                              ? 'DEVIATION / SAFETY'
                              : item.kind === 'stale'
                                ? 'STALE GPS'
                                : 'PRIVACY QUEUE';

                      return (
                        <div
                          key={item.id}
                          className="ping-feed-row"
                          style={{
                            borderLeft: `3px solid ${
                              item.severity === 'error'
                                ? '#dc2626'
                                : item.severity === 'warning'
                                  ? '#d97706'
                                  : '#2563eb'
                            }`,
                          }}
                        >
                          <Flex justify="space-between" align="center" gap={6}>
                            <Tag
                              color={badgeColor}
                              variant="filled"
                              style={{ fontSize: 10, marginInlineEnd: 0 }}
                            >
                              {kindLabel}
                            </Tag>
                            <Text type="secondary" style={{ fontSize: 11 }}>
                              <RelativeTime timestamp={item.timestamp} />
                            </Text>
                          </Flex>
                          <div style={{ marginTop: 4 }}>
                            <Text strong style={{ fontSize: 12 }}>
                              {item.title}
                            </Text>
                          </div>
                          <div>
                            <Text type="secondary" style={{ fontSize: 11 }}>
                              {item.detail}
                            </Text>
                          </div>
                          <Flex gap={6} style={{ marginTop: 8 }} wrap="wrap">
                            {item.alertObj && (
                              <Button
                                size="small"
                                type="primary"
                                ghost
                                icon={<CheckCircleOutlined />}
                                onClick={() => {
                                  acknowledgeAlert(item.alertObj!.id);
                                  void message.success('Alert acknowledged.');
                                }}
                              >
                                {t('admin.acknowledge')}
                              </Button>
                            )}
                            {item.deletionObj && (
                              <Button
                                size="small"
                                danger
                                icon={<DeleteOutlined />}
                                onClick={() => {
                                  approveAndPurgeDeletionRequest(
                                    item.deletionObj!.id,
                                  );
                                  void message.success(
                                    `Purged telemetry for ${item.deletionObj!.studentName}.`,
                                  );
                                }}
                              >
                                Approve &amp; Purge
                              </Button>
                            )}
                            <Button
                              size="small"
                              onClick={() => handleViewPriority(item)}
                            >
                              View
                            </Button>
                          </Flex>
                        </div>
                      );
                    })}
                  </Space>
                </div>
              )}
            </Card>
          </Col>
        </Row>

        {/* Bottom Quick Cards */}
        <Row gutter={[16, 16]}>
          {/* Payment Summary Bar */}
          <Col xs={24} md={8}>
            <Card
              size="small"
              variant="borderless"
              className="elevated-card"
              style={{ height: '100%' }}
              title={
                <Space size={8}>
                  <DollarOutlined style={{ color: '#16a34a' }} />
                  <span>{t('nav.paymentReports')}</span>
                </Space>
              }
              extra={
                <Link to="/admin/payments" style={{ fontSize: 12 }}>
                  Details <ArrowRightOutlined />
                </Link>
              }
              styles={{ body: { padding: 14 } }}
            >
              <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                <div>
                  <Flex justify="space-between" style={{ marginBottom: 4 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Collection Progress
                    </Text>
                    <Text strong style={{ fontSize: 12 }}>
                      {metrics.feeCollectionPct}%
                    </Text>
                  </Flex>
                  <Progress
                    percent={metrics.feeCollectionPct}
                    strokeColor="#16a34a"
                    showInfo={false}
                  />
                </div>

                <div className="dash-payment-bars">
                  <div className="dash-pay-row">
                    <Text style={{ fontSize: 12 }}>
                      {t('payment.totalCollected')}
                    </Text>
                    <Tag color="success" variant="filled" style={{ marginInlineEnd: 0 }}>
                      ₹{metrics.paidInr.toLocaleString('en-IN')}
                    </Tag>
                  </div>
                  <div className="dash-pay-row">
                    <Text style={{ fontSize: 12 }}>
                      {t('payment.totalPending')}
                    </Text>
                    <Tag color="gold" variant="filled" style={{ marginInlineEnd: 0 }}>
                      ₹{metrics.pendingTotalInr.toLocaleString('en-IN')}
                    </Tag>
                  </div>
                  {metrics.overdueInr > 0 && (
                    <div className="dash-pay-row">
                      <Text style={{ fontSize: 12 }}>Overdue / Failed</Text>
                      <Tag color="error" variant="filled" style={{ marginInlineEnd: 0 }}>
                        ₹{metrics.overdueInr.toLocaleString('en-IN')}
                      </Tag>
                    </div>
                  )}
                </div>

                {recentPaidReceipts.length > 0 && (
                  <div style={{ marginTop: 4 }}>
                    <Flex
                      justify="space-between"
                      align="center"
                      style={{ marginBottom: 6 }}
                    >
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        {t('payment.recentReceipts')}
                      </Text>
                      <Tag
                        color={isFirebaseConfigured ? 'processing' : 'default'}
                        variant="filled"
                        style={{ fontSize: 9, marginInlineEnd: 0 }}
                      >
                        {t('qr.liveSyncLabel')}
                      </Tag>
                    </Flex>
                    <Space
                      orientation="vertical"
                      size={5}
                      style={{ width: '100%' }}
                    >
                      {recentPaidReceipts.map((rcp) => (
                        <button
                          key={rcp.id}
                          type="button"
                          onClick={() => setSelectedReceipt(rcp)}
                          className="ping-feed-row"
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            cursor: 'pointer',
                            background: 'transparent',
                          }}
                        >
                          <Flex justify="space-between" align="center" gap={6}>
                            <Text strong style={{ fontSize: 11 }}>
                              {rcp.studentName} · {rcp.busCode}
                            </Text>
                            <Tag
                              color="success"
                              variant="filled"
                              style={{ fontSize: 10, marginInlineEnd: 0 }}
                            >
                              ₹{rcp.amountInr.toLocaleString('en-IN')}
                            </Tag>
                          </Flex>
                          <Flex justify="space-between" align="center" gap={6}>
                            <Text type="secondary" style={{ fontSize: 10 }}>
                              {rcp.billingPeriod} · {rcp.transactionId}
                            </Text>
                            {rcp.paidAt && (
                              <Text type="secondary" style={{ fontSize: 10 }}>
                                <RelativeTime timestamp={rcp.paidAt} />
                              </Text>
                            )}
                          </Flex>
                        </button>
                      ))}
                    </Space>
                  </div>
                )}
              </Space>
            </Card>
          </Col>

          {/* Fuel / Maintenance Snapshot */}
          <Col xs={24} md={8}>
            <Card
              size="small"
              variant="borderless"
              className="elevated-card"
              style={{ height: '100%' }}
              title={
                <Space size={8}>
                  <ToolOutlined style={{ color: '#0284c7' }} />
                  <span>{t('admin.fuelMaintenanceSnapshot')}</span>
                </Space>
              }
              extra={
                <Link to="/admin/ai-optimisation" style={{ fontSize: 12 }}>
                  AI Studio <ArrowRightOutlined />
                </Link>
              }
              styles={{ body: { padding: 14 } }}
            >
              <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                <Flex justify="space-between" align="center" wrap="wrap" gap={6}>
                  <Tag color="purple" variant="filled" style={{ marginInlineEnd: 0 }}>
                    {t('demo.simulatedData')}
                  </Tag>
                  <Tag color="success" variant="filled" style={{ marginInlineEnd: 0 }}>
                    <SafetyCertificateOutlined /> Fleet Readiness {metrics.fleetHealthPct}%
                  </Tag>
                </Flex>

                <div className="dash-payment-bars">
                  <div className="dash-pay-row">
                    <Text style={{ fontSize: 12 }}>
                      <NodeIndexOutlined /> Daily Diesel Saved
                    </Text>
                    <Text strong style={{ color: '#16a34a' }}>
                      {metrics.fuelSavedL} L / run (~₹
                      {metrics.monthlyFuelSavingsInr.toLocaleString('en-IN')}/mo)
                    </Text>
                  </div>
                  <div className="dash-pay-row">
                    <Text style={{ fontSize: 12 }}>Estimated CO₂ Reduced</Text>
                    <Text strong>{metrics.co2SavedKg} kg / run</Text>
                  </div>
                  <div className="dash-pay-row">
                    <Text style={{ fontSize: 12 }}>Scheduled Maintenance</Text>
                    <Tag
                      color={metrics.serviceDueCount > 0 ? 'warning' : 'success'}
                      variant="filled"
                      style={{ marginInlineEnd: 0 }}
                    >
                      {buses.length - metrics.serviceDueCount}/{buses.length} OK ·{' '}
                      {metrics.serviceDueCount} Check Due
                    </Tag>
                  </div>
                  {leadMaintenance && (
                    <div className="dash-pay-row">
                      <Text style={{ fontSize: 12 }}>
                        Predictive Health ({leadMaintenance.prediction.bus_number})
                      </Text>
                      <Tag
                        color={
                          leadMaintenance.prediction.health_score >= 80
                            ? 'success'
                            : 'warning'
                        }
                        variant="filled"
                        style={{ marginInlineEnd: 0 }}
                      >
                        {leadMaintenance.prediction.health_score}/100 ·{' '}
                        {leadMaintenance.source === 'backend'
                          ? 'API'
                          : 'Fallback'}
                      </Tag>
                    </div>
                  )}
                </div>
              </Space>
            </Card>
          </Col>

          {/* Recent 5 Audit Logs */}
          <Col xs={24} md={8}>
            <Card
              size="small"
              variant="borderless"
              className="elevated-card"
              style={{ height: '100%' }}
              title={
                <Space size={8}>
                  <AuditOutlined style={{ color: '#7c3aed' }} />
                  <span>{t('admin.recentAuditLogs')} (5)</span>
                </Space>
              }
              styles={{ body: { padding: 12 } }}
            >
              <Space orientation="vertical" size={6} style={{ width: '100%' }}>
                {recentAuditLogs.map((log) => (
                  <div key={log.id} className="ping-feed-row">
                    <Flex justify="space-between" align="center" gap={6}>
                      <Space size={6}>
                        <Tag
                          color={
                            log.actorRole === 'admin'
                              ? 'purple'
                              : log.actorRole === 'driver'
                                ? 'blue'
                                : 'cyan'
                          }
                          variant="filled"
                          style={{ fontSize: 10, marginInlineEnd: 0 }}
                        >
                          {log.actorRole.toUpperCase()}
                        </Tag>
                        <Text strong style={{ fontSize: 11 }}>
                          {log.actorName}
                        </Text>
                      </Space>
                      <Text type="secondary" style={{ fontSize: 10 }}>
                        <RelativeTime timestamp={log.timestamp} />
                      </Text>
                    </Flex>
                    <Text type="secondary" style={{ fontSize: 11 }} ellipsis>
                      {log.busCode} · {log.action}
                    </Text>
                  </div>
                ))}
              </Space>
            </Card>
          </Col>
        </Row>

        {/* Bottom Operational Feeds: QR Boarding Logs & Geofence Notification Center */}
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={14}>
            <Card
              size="small"
              variant="borderless"
              className="elevated-card"
              style={{ height: '100%' }}
              title={
                <Space size={8} wrap>
                  <QrcodeOutlined style={{ color: '#0d9488' }} />
                  <span>{t('qr.liveAttendanceTitle')}</span>
                  <Tag color="cyan" variant="filled" style={{ marginInlineEnd: 0 }}>
                    {filteredAttendanceLogs.length}
                  </Tag>
                  <Tag
                    color={isFirebaseConfigured ? 'processing' : 'default'}
                    variant="filled"
                    style={{ marginInlineEnd: 0 }}
                  >
                    {t('qr.liveSyncLabel')}
                  </Tag>
                </Space>
              }
              extra={
                <Segmented<'all' | 'boarded' | 'dropped_off'>
                  size="small"
                  value={attendanceFilter}
                  onChange={setAttendanceFilter}
                  options={[
                    { label: t('common.all'), value: 'all' },
                    { label: t('status.boarded'), value: 'boarded' },
                    { label: t('status.droppedOff'), value: 'dropped_off' },
                  ]}
                />
              }
              styles={{ body: { padding: 12 } }}
            >
              <Table<AttendanceLogRecord>
                size="small"
                rowKey="id"
                columns={attendanceColumns}
                dataSource={filteredAttendanceLogs}
                pagination={{ pageSize: 6, hideOnSinglePage: true }}
                scroll={{ x: 600 }}
                locale={{ emptyText: t('qr.noLogsYet') }}
              />
            </Card>
          </Col>

          <Col xs={24} xl={10}>
            <Card
              size="small"
              variant="borderless"
              className="elevated-card"
              style={{ height: '100%' }}
              title={
                <Space size={8} wrap>
                  <BellOutlined style={{ color: '#2563EB' }} />
                  <span>{t('geofence.title')}</span>
                  <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
                    {filteredGeofenceNotifications.length}
                  </Tag>
                </Space>
              }
              extra={
                <Tag
                  color="cyan"
                  variant="filled"
                  icon={<RadarChartOutlined />}
                  style={{ marginInlineEnd: 0 }}
                >
                  {t('geofence.radiusBadge')}
                </Tag>
              }
              styles={{ body: { padding: 12 } }}
            >
              {filteredGeofenceNotifications.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={t('geofence.noAlerts')}
                />
              ) : (
                <div className="dash-priority-list">
                  <Space
                    orientation="vertical"
                    size={8}
                    style={{ width: '100%' }}
                  >
                    {filteredGeofenceNotifications.slice(0, 12).map((notif) => (
                      <div
                        key={notif.id}
                        className="ping-feed-row"
                        style={{
                          borderLeft: `3px solid ${
                            notif.type === 'arrived' ? '#10B981' : '#06B6D4'
                          }`,
                        }}
                      >
                        <Flex justify="space-between" align="center" gap={6}>
                          <Space size={6} wrap>
                            <Tag
                              color={
                                notif.type === 'arrived'
                                  ? 'success'
                                  : 'processing'
                              }
                              variant="filled"
                              style={{ fontSize: 10, marginInlineEnd: 0 }}
                            >
                              {notif.type === 'arrived'
                                ? t('geofence.arrived').toUpperCase()
                                : t('geofence.approaching').toUpperCase()}
                            </Tag>
                            <Tag
                              color="blue"
                              variant="filled"
                              style={{ fontSize: 10, marginInlineEnd: 0 }}
                            >
                              {busCodeById.get(notif.busId) ??
                                notif.busCode ??
                                notif.busId}
                            </Tag>
                            {typeof notif.distanceMeters === 'number' && (
                              <Text type="secondary" style={{ fontSize: 10 }}>
                                {notif.distanceMeters}m
                              </Text>
                            )}
                          </Space>
                          <Text type="secondary" style={{ fontSize: 10 }}>
                            {formatAttendanceClock(notif.timestamp)} ·{' '}
                            <RelativeTime timestamp={notif.timestamp} />
                          </Text>
                        </Flex>
                        <div style={{ marginTop: 4 }}>
                          <Text strong style={{ fontSize: 12 }}>
                            {notif.stopName}
                          </Text>
                        </div>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {notif.message}
                        </Text>
                      </div>
                    ))}
                  </Space>
                </div>
              )}
            </Card>
          </Col>
        </Row>

        <DigitalReceiptModal
          record={selectedReceipt}
          onClose={() => setSelectedReceipt(null)}
        />
      </div>
    </AdminLayout>
  );
});
