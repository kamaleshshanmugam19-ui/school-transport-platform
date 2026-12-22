import {
  AimOutlined,
  BellOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  CreditCardOutlined,
  DeleteOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  PhoneOutlined,
  QrcodeOutlined,
  SafetyCertificateOutlined,
  UserDeleteOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Alert as AntAlert,
  App as AntdApp,
  Avatar,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Input,
  Modal,
  Progress,
  Row,
  Space,
  Switch,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import type { TimelineItemProps } from 'antd';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DriverPresenceBadge } from '../components/DriverPresenceBadge';
import { EtaBadge } from '../components/EtaBadge';
import { MapBusSearchBar } from '../components/MapBusSearchBar';
import { MapCanvas } from '../components/MapCanvas';
import { ParentLayout } from '../components/ParentLayout';
import { RelativeTime } from '../components/RelativeTime';
import { StudentQrPassModal } from '../components/StudentQrPassModal';
import { formatAttendanceClock } from '../utils/qrAttendance';
import { isFirebaseConfigured } from '../lib/firebase';
import {
  calculateEtaMinutesToStop,
  subscribeToBusLocation,
} from '../services/transportService';
import {
  computeDriverPresence,
  computeEtaStatus,
  useT,
  useTransportStore,
} from '../store/useTransportStore';
import type { BoardingStatus, Bus } from '../types/transport';

const { Title, Text } = Typography;

const StalePresenceBanner = memo(function StalePresenceBanner({
  lastSeenAt,
}: {
  lastSeenAt: number;
}) {
  const nowMs = useTransportStore((s) => s.nowMs);
  const staleElapsedSec = Math.max(1, Math.floor((nowMs - lastSeenAt) / 1000));

  return (
    <AntAlert
      type="warning"
      showIcon
      style={{ marginTop: 12, borderRadius: 10 }}
      title={`Live GPS delayed — showing last known location (updated ${staleElapsedSec}s ago) and fallback ETA.`}
    />
  );
});

export function ParentTracker() {
  const t = useT();
  const { message } = AntdApp.useApp();

  const session = useTransportStore((s) => s.session);
  const schools = useTransportStore((s) => s.schools);
  const buses = useTransportStore((s) => s.buses);
  const stops = useTransportStore((s) => s.stops);
  const students = useTransportStore((s) => s.students);
  const trips = useTransportStore((s) => s.trips);
  const alerts = useTransportStore((s) => s.alerts);
  const geofenceNotifications = useTransportStore(
    (s) => s.geofenceNotifications,
  );
  const attendanceLogs = useTransportStore((s) => s.attendanceLogs);
  const payments = useTransportStore((s) => s.payments);
  const deletionRequests = useTransportStore((s) => s.deletionRequests);
  const statusNowMs = useTransportStore(
    (s) => Math.floor(s.nowMs / 2000) * 2000,
  );
  const selectedStudentId = useTransportStore((s) => s.selectedParentStudentId);
  const previewNoActiveTrip = useTransportStore((s) => s.previewNoActiveTrip);

  const setPreviewNoActiveTrip = useTransportStore(
    (s) => s.setPreviewNoActiveTrip,
  );
  const submitDeletionRequest = useTransportStore(
    (s) => s.submitDeletionRequest,
  );
  const setParentSkipPickup = useTransportStore((s) => s.setParentSkipPickup);
  const applyRemoteBusLocation = useTransportStore(
    (s) => s.applyRemoteBusLocation,
  );

  const [recenterCount, setRecenterCount] = useState(0);
  const [searchedBusId, setSearchedBusId] = useState<string | null>(null);
  const [focusBusTrigger, setFocusBusTrigger] = useState(0);
  const [clearInspectTrigger, setClearInspectTrigger] = useState(0);
  const [deletionModalOpen, setDeletionModalOpen] = useState(false);
  const [deletionReason, setDeletionReason] = useState('');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [leaveDate, setLeaveDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [leaveReason, setLeaveReason] = useState('');

  const activeStudentId = session?.studentId ?? selectedStudentId;
  const student = useMemo(
    () => students.find((s) => s.id === activeStudentId) ?? students[0],
    [students, activeStudentId],
  );

  const bus = useMemo(
    () => buses.find((b) => b.id === student.busId) ?? buses[0],
    [buses, student.busId],
  );

  const school = useMemo(
    () => schools.find((s) => s.id === bus.schoolId) ?? schools[0],
    [schools, bus.schoolId],
  );

  const busStops = useMemo(
    () =>
      stops
        .filter((s) => s.busId === bus.id)
        .sort((a, b) => a.sequence - b.sequence),
    [stops, bus.id],
  );

  const studentStop = useMemo(
    () => busStops.find((s) => s.id === student.stopId) ?? busStops[0],
    [busStops, student.stopId],
  );

  const trip = trips[bus.id];
  const isNoActiveTrip = previewNoActiveTrip || trip?.status === 'not_started';
  const etaStatus = computeEtaStatus(
    bus.delayMinutes,
    bus.lastPingAt,
    statusNowMs,
  );
  const presence = computeDriverPresence(
    bus.driverStatus,
    bus.lastSeenAt,
    trip?.status,
    statusNowMs,
  );
  const activeMapBus = useMemo(
    () =>
      searchedBusId ? buses.find((b) => b.id === searchedBusId) ?? bus : bus,
    [buses, searchedBusId, bus],
  );
  const singleBusList = useMemo(() => [activeMapBus], [activeMapBus]);
  const mapStops = useMemo(
    () =>
      stops
        .filter((s) => s.busId === activeMapBus.id)
        .sort((a, b) => a.sequence - b.sequence),
    [stops, activeMapBus.id],
  );

  useEffect(() => {
    if (!isFirebaseConfigured || !searchedBusId || searchedBusId === bus.id) {
      return undefined;
    }
    return subscribeToBusLocation(
      searchedBusId,
      (loc) => {
        if (loc) applyRemoteBusLocation(loc);
      },
      () => {},
    );
  }, [searchedBusId, bus.id, applyRemoteBusLocation]);

  const handleSearchSelectBus = useCallback((picked: Bus) => {
    setSearchedBusId(picked.id);
    setFocusBusTrigger((n) => n + 1);
  }, []);

  const handleSearchClear = useCallback(() => {
    setSearchedBusId(null);
    setClearInspectTrigger((n) => n + 1);
    setRecenterCount((c) => c + 1);
  }, []);

  const handleRecenter = useCallback(() => {
    setRecenterCount((c) => c + 1);
  }, []);
  const completedCount = busStops.filter(
    (s) => s.status === 'completed',
  ).length;
  const progressPct =
    trip?.status === 'completed'
      ? 100
      : Math.round((completedCount / Math.max(1, busStops.length)) * 100);

  const boardingLabelMap: Record<
    BoardingStatus,
    { color: string; label: string }
  > = {
    waiting: { color: 'default', label: t('status.waiting') },
    boarded: { color: 'processing', label: t('status.boarded') },
    dropped_off: { color: 'success', label: t('status.droppedOff') },
    absent: { color: 'warning', label: t('status.absent') },
  };
  const boardingInfo = boardingLabelMap[student.boardingStatus];

  const studentLatestAttendance = useMemo(
    () => attendanceLogs.find((log) => log.studentId === student.id) ?? null,
    [attendanceLogs, student.id],
  );
  const latestAttendanceAt =
    student.lastAttendanceAt ?? studentLatestAttendance?.timestamp;
  const latestAttendanceStop =
    student.lastAttendanceStop ?? studentLatestAttendance?.stopName;

  const studentPayments = useMemo(
    () => payments.filter((p) => p.studentId === student.id),
    [payments, student.id],
  );
  const dueInvoice = useMemo(
    () =>
      studentPayments.find(
        (p) =>
          p.status === 'pending' ||
          p.status === 'overdue' ||
          p.status === 'failed',
      ) ?? null,
    [studentPayments],
  );

  const parentNotifications = useMemo(() => {
    const seen = new Set<string>();
    const alertItems = alerts
      .filter(
        (a) =>
          !a.dedupeKey.startsWith('geofence:') &&
          ((a.busId === bus.id &&
            (a.category === 'arrival' ||
              a.category === 'delay' ||
              a.category === 'completion' ||
              a.category === 'stale')) ||
            (a.category === 'fee' && a.dedupeKey === `fee:${student.id}`)),
      )
      .filter((a) => {
        if (seen.has(a.dedupeKey)) return false;
        seen.add(a.dedupeKey);
        return true;
      })
      .map((a) => ({
        key: a.dedupeKey,
        badgeLabel: a.category.toUpperCase(),
        badgeColor:
          a.category === 'delay' || a.category === 'fee'
            ? 'error'
            : a.category === 'stale'
              ? 'warning'
              : a.category === 'completion'
                ? 'success'
                : 'processing',
        title: a.title,
        detail: a.detail,
        timestamp: a.timestamp,
      }));

    const geoItems = geofenceNotifications
      .filter((n) => n.busId === bus.id)
      .map((n) => ({
        key: `gf-${n.id}`,
        badgeLabel:
          n.type === 'arrived'
            ? t('geofence.arrived').toUpperCase()
            : t('geofence.approaching').toUpperCase(),
        badgeColor: n.type === 'arrived' ? 'success' : 'processing',
        title: n.stopName,
        detail: n.message,
        timestamp: n.timestamp,
      }));

    return [...geoItems, ...alertItems].sort(
      (a, b) => b.timestamp - a.timestamp,
    );
  }, [alerts, bus.id, student.id, geofenceNotifications, t]);

  const latestDeletionReq = useMemo(
    () => deletionRequests.find((r) => r.studentId === student.id) ?? null,
    [deletionRequests, student.id],
  );

  const liveStopEta = useMemo(() => {
    if (!studentStop) return null;
    return calculateEtaMinutesToStop(
      bus.coordinates,
      studentStop.coordinates,
      bus.speedKmh,
    );
  }, [bus.coordinates, bus.speedKmh, studentStop]);

  const etaMinutes =
    trip?.status === 'completed' || studentStop?.status === 'completed'
      ? 0
      : liveStopEta
        ? Math.max(1, liveStopEta.etaMinutes + Math.max(0, bus.delayMinutes))
        : (studentStop?.etaMinutes ?? bus.etaToDestinationMinutes);

  const etaArrivalClock =
    studentStop?.estimatedTime ??
    (trip?.status === 'completed' ? t('status.completed') : '—');

  const timelineItems: TimelineItemProps[] = useMemo(
    () => [
      {
        key: 'departed-school',
        color: 'green',
        icon: <HomeOutlined />,
        title: (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('parent.departedSchool')}
          </Text>
        ),
        content: (
          <div>
            <Text strong>{school.name}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {bus.code} · {bus.routeName}
              </Text>
            </div>
          </div>
        ),
      },
      ...busStops.map((stop): TimelineItemProps => {
        const isChildStop = stop.id === studentStop?.id;
        const isDone = stop.status === 'completed';
        const isNext = stop.status === 'next';

        return {
          key: stop.id,
          color: isDone ? 'green' : isNext ? 'blue' : 'gray',
          loading: isNext && trip?.status === 'in_progress',
          icon: isDone ? <CheckCircleFilled /> : undefined,
          title: (
            <Space orientation="vertical" size={0}>
              <Text
                type={isNext ? undefined : 'secondary'}
                strong={isNext || isChildStop}
                style={{ fontSize: 12 }}
              >
                {stop.estimatedTime}
              </Text>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {stop.scheduledTime}
              </Text>
              {stop.delayMinutes > 0 && !isDone && (
                <Text type="danger" style={{ fontSize: 11 }}>
                  +{stop.delayMinutes}m
                </Text>
              )}
            </Space>
          ),
          content: (
            <div
              className={`timeline-stop-box${isChildStop ? ' is-child-stop' : ''}`}
            >
              <Flex align="center" justify="space-between" gap={8} wrap="wrap">
                <Text strong={isChildStop || isNext}>
                  {stop.sequence}. {stop.name}
                </Text>
                <Space size={4}>
                  {isChildStop && (
                    <Tag
                      color="blue"
                      variant="solid"
                      style={{ marginInlineEnd: 0 }}
                    >
                      {t('parent.yourChildsStop')}
                    </Tag>
                  )}
                  {isNext && !isDone && (
                    <Tag
                      color="processing"
                      variant="filled"
                      style={{ marginInlineEnd: 0 }}
                    >
                      ETA {stop.etaMinutes}m
                    </Tag>
                  )}
                  {isDone && (
                    <Tag
                      color="success"
                      variant="filled"
                      style={{ marginInlineEnd: 0 }}
                    >
                      {t('parent.reached')}
                    </Tag>
                  )}
                </Space>
              </Flex>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {stop.landmark}
              </Text>
            </div>
          ),
        };
      }),
      {
        key: 'completed',
        color: trip?.status === 'completed' ? 'green' : 'gray',
        icon:
          trip?.status === 'completed' ? (
            <CheckCircleFilled />
          ) : (
            <ClockCircleOutlined />
          ),
        title: (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {trip?.status === 'completed'
              ? t('status.completed')
              : `~${bus.etaToDestinationMinutes}m`}
          </Text>
        ),
        content: (
          <div>
            <Text strong>{t('parent.completedStage')}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {bus.routeName}
              </Text>
            </div>
          </div>
        ),
      },
    ],
    [
      busStops,
      bus.code,
      bus.routeName,
      bus.etaToDestinationMinutes,
      school.name,
      studentStop?.id,
      trip?.status,
      t,
    ],
  );

  const handleConfirmDeletion = () => {
    const res = submitDeletionRequest(student.id, deletionReason);
    if (res.ok) {
      message.success(
        `Location data deletion request submitted for ${student.name}.`,
      );
      setDeletionModalOpen(false);
      setDeletionReason('');
    } else {
      message.warning(res.error ?? 'Unable to submit deletion request.');
    }
  };

  const isParentSkipped = Boolean(student.leaveRequest?.isAbsentToday);

  const handleToggleSkipPickup = (checked: boolean) => {
    const res = setParentSkipPickup(
      student.id,
      checked,
      leaveDate,
      leaveReason,
    );
    if (res.ok) {
      if (checked) {
        message.info(
          `${student.name} marked Absent Today (${leaveDate}) — Driver checklist updated.`,
        );
      } else {
        message.success(`Pickup restored for ${student.name}.`);
      }
    } else {
      message.error(res.error);
    }
  };

  return (
    <ParentLayout
      headerCenter={
        <Space size={6} className="surface-pill">
          <Text type="secondary" style={{ fontSize: 11 }}>
            {t('parent.noActiveTripToggle')}
          </Text>
          <Switch
            size="small"
            checked={previewNoActiveTrip}
            onChange={setPreviewNoActiveTrip}
          />
        </Space>
      }
      onJumpToPrivacy={() => setDeletionModalOpen(true)}
    >
      <div className="parent-container">
        <Flex
          align="center"
          justify="space-between"
          wrap="wrap"
          gap={12}
          style={{ marginBottom: 16 }}
        >
          <div>
            <Space size={8} align="center" wrap>
              <SafetyCertificateOutlined
                style={{ fontSize: 20, color: '#1677ff' }}
              />
              <Title level={4} style={{ margin: 0 }}>
                {t('parent.title')}
              </Title>
              <Tag color="geekblue" variant="filled">
                {school.shortName}
              </Tag>
            </Space>
            <div>
              <Text type="secondary" style={{ fontSize: 13 }}>
                {t('parent.loggedInAs')}: <strong>{student.parentName}</strong> ·{' '}
                {t('parent.child')}: <strong>{student.name}</strong> (
                {student.grade}) · <strong>{bus.code}</strong>
              </Text>
            </div>
          </div>

          <Flex align="center" gap={8} wrap="wrap">
            <Button
              size="small"
              icon={<QrcodeOutlined />}
              onClick={() => {
                setQrModalOpen(true);
              }}
            >
              {t('parent.studentQrPass')}
            </Button>
            <Link to="/parent/payments">
              <Button size="small" icon={<CreditCardOutlined />}>
                {t('nav.feesReceipts')}
              </Button>
            </Link>
          </Flex>
        </Flex>

        {dueInvoice && (
          <AntAlert
            type={dueInvoice.status === 'overdue' ? 'error' : 'warning'}
            showIcon
            style={{ marginBottom: 16, borderRadius: 12 }}
            title={`₹${dueInvoice.amountInr.toLocaleString('en-IN')} (${dueInvoice.billingPeriod})`}
            description={`Due by ${dueInvoice.dueDate} for ${student.name} (${bus.code}).`}
            action={
              <Link to="/parent/payments?pay=1">
                <Button type="primary" size="small">
                  {t('parent.payNow')}
                </Button>
              </Link>
            }
          />
        )}

        {isNoActiveTrip ? (
          <Card
            variant="borderless"
            className="elevated-card"
            styles={{ body: { padding: 36 } }}
          >
            <Empty
              description={
                <Space orientation="vertical" size={6}>
                  <Title level={4} style={{ margin: 0 }}>
                    {t('parent.noActiveTripTitle')}
                  </Title>
                  <Text type="secondary">
                    {student.name} · <strong>{bus.code}</strong> ({bus.routeName})
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {studentStop?.name} ({studentStop?.scheduledTime})
                  </Text>
                </Space>
              }
            >
              <Space>
                {previewNoActiveTrip && (
                  <Button
                    type="primary"
                    onClick={() => setPreviewNoActiveTrip(false)}
                  >
                    {t('parent.returnActiveTrip')}
                  </Button>
                )}
                <Link to="/parent/payments">
                  <Button icon={<CreditCardOutlined />}>
                    {t('parent.viewFeesReceipts')}
                  </Button>
                </Link>
              </Space>
            </Empty>
          </Card>
        ) : (
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            {etaStatus === 'stale' && (
              <AntAlert
                type="warning"
                showIcon
                style={{ borderRadius: 12 }}
                title={`${t('status.stale')} · ${bus.code}`}
                description={
                  <RelativeTime
                    timestamp={bus.lastPingAt}
                    prefix="Last GPS ping "
                  />
                }
              />
            )}

            {etaStatus === 'delayed' && (
              <AntAlert
                type="error"
                showIcon
                style={{ borderRadius: 12 }}
                title={`${bus.code} ${t('status.delayed')} (+${bus.delayMinutes}m)`}
                description={bus.routeName}
              />
            )}

            <Row gutter={[16, 16]}>
              <Col xs={24} lg={14}>
                <Card
                  variant="borderless"
                  className="elevated-card"
                  title={
                    <Space size={8}>
                      <EnvironmentOutlined style={{ color: '#1677ff' }} />
                      <span>
                        {t('parent.liveChildMap')} · {activeMapBus.code}
                      </span>
                    </Space>
                  }
                  extra={
                    <Button
                      size="small"
                      icon={<AimOutlined />}
                      onClick={handleRecenter}
                    >
                      {t('common.recenter')}
                    </Button>
                  }
                  styles={{ body: { padding: 10 } }}
                >
                  <div style={{ marginBottom: 10 }}>
                    <MapBusSearchBar
                      buses={buses}
                      selectedBusId={searchedBusId}
                      onSelectBus={handleSearchSelectBus}
                      onClear={handleSearchClear}
                    />
                  </div>
                  <MapCanvas
                    buses={singleBusList}
                    stops={mapStops}
                    selectedBusId={activeMapBus.id}
                    highlightedStopId={
                      activeMapBus.id === bus.id
                        ? (studentStop?.id ?? null)
                        : null
                    }
                    compareMode={
                      activeMapBus.activeRouteMode === 'optimised'
                        ? 'optimised'
                        : 'naive'
                    }
                    fitBusId={searchedBusId ? null : bus.id}
                    recenterTrigger={recenterCount}
                    focusBusTrigger={focusBusTrigger}
                    clearInspectTrigger={clearInspectTrigger}
                    schoolLocation={school.coordinates}
                    schoolLabel={school.shortName}
                    height={285}
                    fitPadding={42}
                    toolbarVariant="parent"
                  />
                </Card>
              </Col>

              <Col xs={24} lg={10}>
                <Card
                  variant="borderless"
                  className="elevated-card"
                  style={{ height: '100%' }}
                  styles={{ body: { padding: 20 } }}
                >
                  <Flex
                    justify="space-between"
                    align="flex-start"
                    wrap="wrap"
                    gap={8}
                  >
                    <Space align="center" size={10}>
                      <Avatar
                        size={40}
                        style={{ backgroundColor: student.avatarColor }}
                        icon={<UserOutlined />}
                      />
                      <div>
                        <Flex align="center" gap={6} wrap="wrap">
                          <Text strong style={{ fontSize: 15 }}>
                            {student.name}
                          </Text>
                          <Tag color={boardingInfo.color} variant="filled">
                            {boardingInfo.label}
                          </Tag>
                          {latestAttendanceAt && (
                            <Tag color="cyan" variant="filled">
                              {formatAttendanceClock(latestAttendanceAt)} ·{' '}
                              <RelativeTime timestamp={latestAttendanceAt} />
                            </Tag>
                          )}
                        </Flex>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {student.grade} · {latestAttendanceStop || studentStop?.name}
                        </Text>
                      </div>
                    </Space>

                    <Space size={6} wrap>
                      <DriverPresenceBadge status={presence} compact />
                      <EtaBadge
                        delayMinutes={bus.delayMinutes}
                        lastPingAt={bus.lastPingAt}
                        showPingAge
                      />
                    </Space>
                  </Flex>

                  {presence === 'stale' && (
                    <StalePresenceBanner lastSeenAt={bus.lastSeenAt} />
                  )}

                  {presence === 'offline' && (
                    <AntAlert
                      type="info"
                      showIcon
                      style={{ marginTop: 12, borderRadius: 10 }}
                      title="Driver temporarily offline — showing fallback scheduled ETA."
                    />
                  )}

                  <div className="eta-countdown-box">
                    <div>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {t('parent.estimatedArrival')} {studentStop?.name}
                      </Text>
                      <div className="eta-big-number">
                        {etaMinutes === 0
                          ? t('parent.reached')
                          : `${etaMinutes} min`}
                      </div>
                      <Text strong style={{ fontSize: 13, color: 'var(--eta-clock-color)' }}>
                        {t('parent.etaClock')}: {etaArrivalClock}
                      </Text>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <Tag color="blue" variant="filled">
                        {bus.code}
                      </Tag>
                      {liveStopEta && etaMinutes > 0 && (
                        <div style={{ marginTop: 4 }}>
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            {t('eta.distanceToStop')}:{' '}
                            <strong>{liveStopEta.distanceKm} km</strong>
                          </Text>
                        </div>
                      )}
                      <div style={{ marginTop: 4 }}>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {bus.speedKmh} km/h · {t('driver.lastUpdated')}:{' '}
                          <RelativeTime timestamp={bus.lastPingAt} />
                        </Text>
                      </div>
                    </div>
                  </div>

                  <Progress
                    percent={progressPct}
                    size="small"
                    strokeColor={
                      etaStatus === 'delayed'
                        ? '#dc2626'
                        : etaStatus === 'stale'
                          ? '#d97706'
                          : '#1677ff'
                    }
                  />

                  <Flex
                    justify="space-between"
                    align="center"
                    wrap="wrap"
                    gap={8}
                    style={{
                      marginTop: 14,
                      paddingTop: 12,
                      borderTop: '1px solid rgba(148,163,184,0.2)',
                    }}
                  >
                    <Space size={10} wrap>
                      <Text style={{ fontSize: 12 }}>
                        <strong>{t('role.driver')}:</strong> {bus.driverName}
                      </Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        <PhoneOutlined /> {bus.driverPhone}
                      </Text>
                    </Space>
                    <Link to="/parent/payments">
                      <Tag
                        color={dueInvoice ? 'gold' : 'success'}
                        variant="filled"
                        style={{ cursor: 'pointer', marginInlineEnd: 0 }}
                      >
                        {dueInvoice
                          ? `₹${dueInvoice.amountInr.toLocaleString('en-IN')}`
                          : 'Paid ✓'}
                      </Tag>
                    </Link>
                  </Flex>
                </Card>
              </Col>
            </Row>

            <Row gutter={[16, 16]}>
              <Col xs={24} lg={14}>
                <Card
                  variant="borderless"
                  className="elevated-card"
                  title={t('parent.liveRouteTimeline')}
                  extra={
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {completedCount}/{busStops.length}
                    </Text>
                  }
                  styles={{ body: { padding: '20px 20px 8px' } }}
                >
                  <Timeline mode="start" items={timelineItems} />
                </Card>
              </Col>

              <Col xs={24} lg={10}>
                <Space
                  orientation="vertical"
                  size={16}
                  style={{ width: '100%' }}
                >
                  <Card
                    variant="borderless"
                    className="elevated-card"
                    title={
                      <Space size={8}>
                        <BellOutlined style={{ color: '#1677ff' }} />
                        <span>{t('parent.notificationCenter')}</span>
                      </Space>
                    }
                    extra={
                      <Tag variant="filled" color="blue">
                        {parentNotifications.length}
                      </Tag>
                    }
                    styles={{ body: { padding: 14 } }}
                  >
                    <Space
                      orientation="vertical"
                      size={8}
                      style={{ width: '100%' }}
                    >
                      {parentNotifications.map((item) => (
                        <div key={item.key} className="ping-feed-row">
                          <Flex justify="space-between" align="center" gap={6}>
                            <Tag
                              color={item.badgeColor}
                              variant="filled"
                              style={{ fontSize: 10, marginInlineEnd: 0 }}
                            >
                              {item.badgeLabel}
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
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            {item.detail}
                          </Text>
                        </div>
                      ))}
                    </Space>
                  </Card>

                  <Card
                    variant="borderless"
                    className="elevated-card"
                    styles={{ body: { padding: 16 } }}
                  >
                    <Flex
                      justify="space-between"
                      align="center"
                      gap={10}
                      wrap="wrap"
                    >
                      <Space size={8}>
                        <UserDeleteOutlined style={{ color: '#d97706' }} />
                        <Text strong style={{ fontSize: 13 }}>
                          {t('leave.skipPickupToggle')}
                        </Text>
                      </Space>
                      <Switch
                        checked={isParentSkipped}
                        onChange={handleToggleSkipPickup}
                      />
                    </Flex>

                    <div style={{ marginTop: 10 }}>
                      <Flex gap={8} wrap="wrap">
                        <Input
                          type="date"
                          size="small"
                          prefix={<CalendarOutlined />}
                          style={{ width: 150 }}
                          value={student.leaveRequest?.date ?? leaveDate}
                          onChange={(e) => setLeaveDate(e.target.value)}
                          disabled={isParentSkipped}
                        />
                        <Input
                          size="small"
                          style={{ flex: 1, minWidth: 160 }}
                          placeholder="Optional reason (e.g., Family event)..."
                          value={
                            isParentSkipped
                              ? (student.leaveRequest?.reason ?? leaveReason)
                              : leaveReason
                          }
                          onChange={(e) => setLeaveReason(e.target.value)}
                          disabled={isParentSkipped}
                        />
                      </Flex>
                      {isParentSkipped && (
                        <AntAlert
                          type="warning"
                          showIcon
                          style={{ marginTop: 10, borderRadius: 10 }}
                          title={`${t('leave.skippedByParent')} · ${student.leaveRequest?.date}`}
                          description={`Driver notified on ${bus.code} stop checklist. Toggle switch off to cancel leave.`}
                        />
                      )}
                    </div>
                  </Card>

                  <Card
                    variant="borderless"
                    className="elevated-card"
                    styles={{ body: { padding: 16 } }}
                  >
                    <Flex
                      justify="space-between"
                      align="flex-start"
                      gap={12}
                      wrap="wrap"
                    >
                      <div style={{ flex: 1 }}>
                        <Text strong style={{ fontSize: 13 }}>
                          {t('parent.privacyTitle')}
                        </Text>
                        <div>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            {t('parent.privacyDesc')}
                          </Text>
                        </div>
                      </div>
                      {latestDeletionReq && (
                        <Tag
                          color={
                            latestDeletionReq.status === 'purged'
                              ? 'success'
                              : 'gold'
                          }
                          variant="filled"
                        >
                          {latestDeletionReq.status.toUpperCase()}
                        </Tag>
                      )}
                    </Flex>

                    <Button
                      danger
                      block
                      icon={<DeleteOutlined />}
                      style={{ marginTop: 12 }}
                      disabled={latestDeletionReq?.status === 'pending'}
                      onClick={() => setDeletionModalOpen(true)}
                    >
                      {latestDeletionReq?.status === 'pending'
                        ? t('parent.deletionPending')
                        : t('parent.requestDeletion')}
                    </Button>
                  </Card>
                </Space>
              </Col>
            </Row>
          </Space>
        )}

        <Modal
          title={t('parent.requestDeletion')}
          open={deletionModalOpen}
          onCancel={() => setDeletionModalOpen(false)}
          onOk={handleConfirmDeletion}
          okText={t('parent.requestDeletion')}
          okButtonProps={{ danger: true }}
        >
          <Space orientation="vertical" size={10} style={{ width: '100%' }}>
            <Text>
              Submit a formal request to purge historical location access logs
              and boarding telemetry for <strong>{student.name}</strong> (
              {bus.code}).
            </Text>
            <Input.TextArea
              rows={3}
              placeholder="Optional reason..."
              value={deletionReason}
              onChange={(e) => setDeletionReason(e.target.value)}
            />
          </Space>
        </Modal>

        <StudentQrPassModal
          open={qrModalOpen}
          onClose={() => setQrModalOpen(false)}
          student={student}
          bus={bus}
          school={school}
          studentStop={studentStop}
          lastAttendanceAt={latestAttendanceAt}
          lastAttendanceStop={latestAttendanceStop}
        />
      </div>
    </ParentLayout>
  );
}
