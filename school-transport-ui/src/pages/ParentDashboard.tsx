import {
  BellOutlined,
  CalendarOutlined,
  CarOutlined,
  CreditCardOutlined,
  EnvironmentOutlined,
  FullscreenOutlined,
  InfoCircleOutlined,
  PhoneOutlined,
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
  Progress,
  Row,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DriverPresenceBadge } from '../components/DriverPresenceBadge';
import { EtaBadge } from '../components/EtaBadge';
import { MapBusSearchBar } from '../components/MapBusSearchBar';
import { MapCanvas } from '../components/MapCanvas';
import { ParentLayout } from '../components/ParentLayout';
import {
  DigitalReceiptModal,
  RazorpayCheckoutModal,
} from '../components/RazorpayCheckoutModal';
import { RelativeTime } from '../components/RelativeTime';
import {
  StudentQrPassCard,
  StudentQrPassModal,
} from '../components/StudentQrPassModal';
import {
  buildStudentQrUrl,
  formatAttendanceClock,
} from '../utils/qrAttendance';
import { isFirebaseConfigured } from '../lib/firebase';
import {
  finalizeFeePaymentPersistence,
  type BackendPaymentOrderContext,
} from '../services/paymentService';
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
import type {
  BoardingStatus,
  Bus,
  PaymentMethod,
  PaymentRecord,
} from '../types/transport';

const { Title, Text } = Typography;

export const ParentDashboard = memo(function ParentDashboard() {
  const t = useT();
  const navigate = useNavigate();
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
  const selectedStudentId = useTransportStore((s) => s.selectedParentStudentId);
  const previewNoActiveTrip = useTransportStore((s) => s.previewNoActiveTrip);
  const statusNowMs = useTransportStore(
    (s) => Math.floor(s.nowMs / 5000) * 5000,
  );

  const setPreviewNoActiveTrip = useTransportStore(
    (s) => s.setPreviewNoActiveTrip,
  );
  const setParentSkipPickup = useTransportStore((s) => s.setParentSkipPickup);
  const applyRemoteBusLocation = useTransportStore(
    (s) => s.applyRemoteBusLocation,
  );
  const processRazorpayPayment = useTransportStore(
    (s) => s.processRazorpayPayment,
  );
  const mergeRemotePayments = useTransportStore((s) => s.mergeRemotePayments);

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [receiptModalRecord, setReceiptModalRecord] =
    useState<PaymentRecord | null>(null);
  const [searchedBusId, setSearchedBusId] = useState<string | null>(null);
  const [mapFocusTrigger, setMapFocusTrigger] = useState(0);
  const [mapClearTrigger, setMapClearTrigger] = useState(0);
  const [mapRecenterTrigger, setMapRecenterTrigger] = useState(0);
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
  const activeMapBus = useMemo(
    () =>
      searchedBusId ? buses.find((b) => b.id === searchedBusId) ?? bus : bus,
    [buses, searchedBusId, bus],
  );
  const mapBusList = useMemo(() => [activeMapBus], [activeMapBus]);
  const mapBusStops = useMemo(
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
    setMapFocusTrigger((n) => n + 1);
  }, []);

  const handleSearchClear = useCallback(() => {
    setSearchedBusId(null);
    setMapClearTrigger((n) => n + 1);
    setMapRecenterTrigger((n) => n + 1);
  }, []);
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

  const presence = computeDriverPresence(
    bus.driverStatus,
    bus.lastSeenAt,
    trip?.status,
    statusNowMs,
  );
  const etaStatus = computeEtaStatus(
    bus.delayMinutes,
    bus.lastPingAt,
    statusNowMs,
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
  const completedCount = useMemo(
    () => busStops.filter((s) => s.status === 'completed').length,
    [busStops],
  );
  const progressPct =
    trip?.status === 'completed'
      ? 100
      : Math.round((completedCount / Math.max(1, busStops.length)) * 100);

  const trafficReasonText = useMemo(() => {
    if (isNoActiveTrip) {
      return `Scheduled stop ${studentStop?.name ?? ''} at ${studentStop?.scheduledTime ?? '—'} (No active trip).`;
    }
    if (presence === 'offline' || etaStatus === 'stale') {
      return `Fallback corridor schedule active for ${studentStop?.name ?? 'assigned stop'}.`;
    }
    const delta = bus.predictedEtaMinutes - bus.baselineEtaMinutes;
    if (bus.delayMinutes > 5) {
      return `Traffic buildup along ${bus.routeName} added +${bus.delayMinutes} min to ML ETA (${t('demo.simulatedData')}).`;
    }
    if (delta < 0) {
      return `OR-Tools + ML traffic model saves ${Math.abs(delta)} min vs baseline corridor speed (${t('demo.simulatedData')}).`;
    }
    return `Live traffic adjustment (+${Math.max(0, bus.delayMinutes)} min) around ${studentStop?.name ?? bus.routeName} (${t('demo.simulatedData')}).`;
  }, [
    isNoActiveTrip,
    presence,
    etaStatus,
    bus.predictedEtaMinutes,
    bus.baselineEtaMinutes,
    bus.delayMinutes,
    bus.routeName,
    studentStop?.name,
    studentStop?.scheduledTime,
    t,
  ]);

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
  const latestPaidInvoice = useMemo(
    () => studentPayments.find((p) => p.status === 'paid') ?? null,
    [studentPayments],
  );

  const recentNotifications = useMemo(() => {
    const seen = new Set<string>();
    const alertItems = alerts
      .filter(
        (a) =>
          !a.dedupeKey.startsWith('geofence:') &&
          ((a.busId === bus.id &&
            (a.category === 'arrival' ||
              a.category === 'delay' ||
              a.category === 'completion' ||
              a.category === 'stale' ||
              a.category === 'leave')) ||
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
            : a.category === 'leave' || a.category === 'stale'
              ? 'warning'
              : a.category === 'completion'
                ? 'success'
                : 'processing',
        title: a.title,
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
        title: n.message || n.stopName,
        timestamp: n.timestamp,
      }));

    return [...geoItems, ...alertItems]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 4);
  }, [alerts, bus.id, student.id, geofenceNotifications, t]);

  const isParentSkipped = Boolean(student.leaveRequest?.isAbsentToday);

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

  const handleToggleSkipPickup = useCallback(
    (checked: boolean) => {
      const res = setParentSkipPickup(
        student.id,
        checked,
        leaveDate,
        leaveReason,
      );
      if (res.ok) {
        if (checked) {
          void message.info(
            `Driver notified: ${student.name} skipped for ${leaveDate}.`,
          );
        } else {
          void message.success(
            `Leave cancelled for ${student.name}. Pickup resumed.`,
          );
        }
      }
    },
    [setParentSkipPickup, student.id, student.name, leaveDate, leaveReason, message],
  );

  const studentLatestAttendance = useMemo(
    () => attendanceLogs.find((log) => log.studentId === student.id) ?? null,
    [attendanceLogs, student.id],
  );
  const latestAttendanceAt =
    student.lastAttendanceAt ?? studentLatestAttendance?.timestamp;
  const latestAttendanceStop =
    student.lastAttendanceStop ?? studentLatestAttendance?.stopName;
  const qrPayload = useMemo(
    () => buildStudentQrUrl(student.id, bus.id),
    [student.id, bus.id],
  );

  const handleOpenQrModal = useCallback(() => {
    setQrModalOpen(true);
  }, []);

  return (
    <ParentLayout
      headerCenter={
        <Space size={6} className="header-hide-sm">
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
    >
      <div className="parent-shell">
        <Space orientation="vertical" size={16} style={{ width: '100%' }}>
          {/* Child & Bus Hero Card */}
          <Card
            variant="borderless"
            className="parent-hero-card elevated-card"
            styles={{ body: { padding: '18px 20px' } }}
          >
            <Flex
              align="center"
              justify="space-between"
              wrap="wrap"
              gap={14}
            >
              <Space align="center" size={14}>
                <Avatar
                  size={52}
                  style={{ backgroundColor: student.avatarColor }}
                  icon={<UserOutlined />}
                />
                <div>
                  <Space size={6} wrap>
                    <Title level={4} style={{ margin: 0 }}>
                      {student.name}
                    </Title>
                    <Tag color={boardingInfo.color} variant="filled">
                      {boardingInfo.label}
                    </Tag>
                    {latestAttendanceAt && (
                      <Tag color="cyan" variant="filled">
                        {formatAttendanceClock(latestAttendanceAt)} ·{' '}
                        <RelativeTime timestamp={latestAttendanceAt} />
                      </Tag>
                    )}
                    {isParentSkipped && (
                      <Tag color="warning" variant="filled">
                        {t('leave.skippedByParent')}
                      </Tag>
                    )}
                    <Tag color="purple" variant="filled">
                      {t('demo.simulatedData')}
                    </Tag>
                  </Space>
                  <div style={{ marginTop: 3 }}>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      {student.grade} · {school.shortName} ·{' '}
                      <CarOutlined /> <strong>{bus.code}</strong> ({bus.routeName})
                    </Text>
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <Space size={10} wrap>
                      <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
                        {t('role.driver')}: {bus.driverName} ·{' '}
                        <PhoneOutlined /> {bus.driverPhone}
                      </Tag>
                      <DriverPresenceBadge status={presence} compact />
                    </Space>
                  </div>
                </div>
              </Space>

              <Space orientation="vertical" align="end" size={6}>
                {isNoActiveTrip ? (
                  <Tag color="default" variant="filled" style={{ fontSize: 12, padding: '3px 10px' }}>
                    {t('parent.noActiveTripToggle')}
                  </Tag>
                ) : (
                  <EtaBadge
                    delayMinutes={bus.delayMinutes}
                    lastPingAt={bus.lastPingAt}
                    showPingAge
                  />
                )}
                <Text type="secondary" style={{ fontSize: 11 }}>
                  Stop: <strong>{studentStop?.name ?? '—'}</strong> · Seat #
                  {student.seatNumber ?? '—'}
                </Text>
              </Space>
            </Flex>
          </Card>

          {/* Live ETA & Mini-Map Row */}
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={10}>
              <Card
                variant="borderless"
                className="elevated-card"
                style={{ height: '100%' }}
                title={
                  <Space size={8}>
                    <CarOutlined style={{ color: '#1677ff' }} />
                    <span>{t('parent.estimatedArrival')} {studentStop?.name}</span>
                  </Space>
                }
                styles={{ body: { padding: 18 } }}
              >
                {isNoActiveTrip ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      <Space orientation="vertical" size={4}>
                        <Text strong>{t('parent.noActiveTripTitle')}</Text>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          Scheduled pickup/drop: {studentStop?.scheduledTime}
                        </Text>
                      </Space>
                    }
                  >
                    {previewNoActiveTrip && (
                      <Button
                        size="small"
                        type="primary"
                        onClick={() => setPreviewNoActiveTrip(false)}
                      >
                        {t('parent.returnActiveTrip')}
                      </Button>
                    )}
                  </Empty>
                ) : (
                  <Space
                    orientation="vertical"
                    size={12}
                    style={{ width: '100%' }}
                  >
                    <div className="eta-countdown-box">
                      <div>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          Estimated Arrival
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

                    <AntAlert
                      type={bus.delayMinutes > 5 ? 'warning' : 'info'}
                      showIcon
                      icon={<InfoCircleOutlined />}
                      style={{ borderRadius: 10 }}
                      title={trafficReasonText}
                    />
                  </Space>
                )}
              </Card>
            </Col>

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
                    type="primary"
                    size="small"
                    icon={<FullscreenOutlined />}
                    onClick={() => navigate('/parent/tracker')}
                  >
                    {t('parent.expandMap')}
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
                  buses={mapBusList}
                  stops={mapBusStops}
                  selectedBusId={activeMapBus.id}
                  highlightedStopId={
                    activeMapBus.id === bus.id ? (studentStop?.id ?? null) : null
                  }
                  compareMode={
                    activeMapBus.activeRouteMode === 'optimised'
                      ? 'optimised'
                      : 'naive'
                  }
                  fitBusId={searchedBusId ? null : bus.id}
                  focusBusTrigger={mapFocusTrigger}
                  clearInspectTrigger={mapClearTrigger}
                  recenterTrigger={mapRecenterTrigger}
                  schoolLocation={school.coordinates}
                  schoolLabel={school.shortName}
                  height={246}
                  fitPadding={40}
                  toolbarVariant="parent"
                />
              </Card>
            </Col>
          </Row>

          {/* Quick Self-Service Tiles */}
          <Row gutter={[16, 16]}>
            {/* Fee Status */}
            <Col xs={24} sm={12} xl={6}>
              <Card
                size="small"
                variant="borderless"
                className="elevated-card"
                style={{ height: '100%' }}
                title={
                  <Space size={6}>
                    <CreditCardOutlined style={{ color: '#16a34a' }} />
                    <span>{t('parent.feeStatus')}</span>
                  </Space>
                }
                styles={{ body: { padding: 14 } }}
              >
                <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                  {dueInvoice ? (
                    <>
                      <Flex justify="space-between" align="center">
                        <Tag color="gold" variant="filled">
                          {t('payment.pendingStatus')}
                        </Tag>
                        <Text strong style={{ fontSize: 16 }}>
                          ₹{dueInvoice.amountInr.toLocaleString('en-IN')}
                        </Text>
                      </Flex>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {dueInvoice.billingPeriod} · Due {dueInvoice.dueDate}
                      </Text>
                      <Flex gap={6}>
                        <Button
                          type="primary"
                          block
                          icon={<CreditCardOutlined />}
                          onClick={() => setCheckoutOpen(true)}
                        >
                          {t('parent.payNow')}
                        </Button>
                      </Flex>
                    </>
                  ) : (
                    <>
                      <Flex justify="space-between" align="center">
                        <Tag color="success" variant="filled">
                          {t('payment.paidStatus')} ✓
                        </Tag>
                        <Text strong style={{ fontSize: 15, color: '#16a34a' }}>
                          Up to date
                        </Text>
                      </Flex>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        Receipt: {latestPaidInvoice?.receiptId ?? 'Active Pass'}
                      </Text>
                      <Flex gap={6}>
                        {latestPaidInvoice && (
                          <Button
                            block
                            onClick={() =>
                              setReceiptModalRecord(latestPaidInvoice)
                            }
                          >
                            {t('payment.viewReceipt')}
                          </Button>
                        )}
                        <Button
                          block={!latestPaidInvoice}
                          onClick={() => navigate('/parent/payments')}
                        >
                          {t('nav.feesReceipts')}
                        </Button>
                      </Flex>
                    </>
                  )}
                </Space>
              </Card>
            </Col>

            {/* Skip Pickup Today */}
            <Col xs={24} sm={12} xl={6}>
              <Card
                size="small"
                variant="borderless"
                className="elevated-card"
                style={{ height: '100%' }}
                title={
                  <Space size={6}>
                    <UserDeleteOutlined style={{ color: '#d97706' }} />
                    <span>Skip Pickup Today</span>
                  </Space>
                }
                extra={
                  <Switch
                    checked={isParentSkipped}
                    onChange={handleToggleSkipPickup}
                  />
                }
                styles={{ body: { padding: 14 } }}
              >
                <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                  <Input
                    type="date"
                    size="small"
                    prefix={<CalendarOutlined />}
                    value={student.leaveRequest?.date ?? leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    disabled={isParentSkipped}
                  />
                  <Input
                    size="small"
                    placeholder="Reason (optional)"
                    value={
                      isParentSkipped
                        ? (student.leaveRequest?.reason ?? leaveReason)
                        : leaveReason
                    }
                    onChange={(e) => setLeaveReason(e.target.value)}
                    disabled={isParentSkipped}
                  />
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    {isParentSkipped
                      ? `Synced: ${bus.code} driver stop checklist updated.`
                      : 'Toggle ON to notify driver to skip stop today.'}
                  </Text>
                </Space>
              </Card>
            </Col>

            {/* Student QR Pass */}
            <Col xs={24} sm={12} xl={6}>
              <StudentQrPassCard
                student={student}
                bus={bus}
                qrPayload={qrPayload}
                boardingLabel={boardingInfo.label}
                boardingColor={boardingInfo.color}
                lastAttendanceAt={latestAttendanceAt}
                onOpenModal={handleOpenQrModal}
              />
            </Col>

            {/* Recent 3 Notifications */}
            <Col xs={24} sm={12} xl={6}>
              <Card
                size="small"
                variant="borderless"
                className="elevated-card"
                style={{ height: '100%' }}
                title={
                  <Space size={6}>
                    <BellOutlined style={{ color: '#2563eb' }} />
                    <span>{t('parent.notificationCenter')}</span>
                  </Space>
                }
                extra={
                  <Button
                    type="link"
                    size="small"
                    onClick={() => navigate('/parent/tracker')}
                  >
                    Timeline
                  </Button>
                }
                styles={{ body: { padding: 12 } }}
              >
                {recentNotifications.length === 0 ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="No alerts yet"
                  />
                ) : (
                  <Space
                    orientation="vertical"
                    size={6}
                    style={{ width: '100%' }}
                  >
                    {recentNotifications.map((item) => (
                      <div key={item.key} className="ping-feed-row">
                        <Flex justify="space-between" align="center" gap={6}>
                          <Tag
                            color={item.badgeColor}
                            variant="filled"
                            style={{ fontSize: 9, marginInlineEnd: 0 }}
                          >
                            {item.badgeLabel}
                          </Tag>
                          <Text type="secondary" style={{ fontSize: 10 }}>
                            <RelativeTime timestamp={item.timestamp} />
                          </Text>
                        </Flex>
                        <Text
                          strong
                          ellipsis
                          style={{ fontSize: 11, display: 'block', marginTop: 2 }}
                        >
                          {item.title}
                        </Text>
                      </div>
                    ))}
                  </Space>
                )}
              </Card>
            </Col>
          </Row>
        </Space>

        {/* Student QR Boarding Pass Modal */}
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

        <RazorpayCheckoutModal
          open={checkoutOpen}
          studentId={student.id}
          studentName={student.name}
          parentName={student.parentName}
          parentEmail={student.parentEmail}
          parentPhone={student.parentPhone}
          busId={bus.id}
          busCode={bus.code}
          schoolName={school.name}
          cycle={dueInvoice?.cycle ?? 'monthly'}
          billingPeriod={dueInvoice?.billingPeriod ?? 'Dec 2026'}
          amountInr={dueInvoice?.amountInr}
          onCancel={() => setCheckoutOpen(false)}
          onPay={(
            method: PaymentMethod,
            simulateFailure = false,
            externalPaymentId?: string,
            backendOrder?: BackendPaymentOrderContext,
          ) => {
            const res = processRazorpayPayment({
              paymentId: dueInvoice?.id,
              studentId: student.id,
              cycle: dueInvoice?.cycle ?? 'monthly',
              method,
              simulateFailure,
              externalTransactionId: externalPaymentId,
              amountOverrideInr: dueInvoice?.amountInr,
            });
            setCheckoutOpen(false);
            if (res.ok && res.record) {
              const paidRec = res.record;
              setReceiptModalRecord(paidRec);
              void message.success(
                `Fee paid! Digital receipt ${paidRec.receiptId} saved.`,
              );
              void finalizeFeePaymentPersistence({
                firestoreInput: {
                  invoiceId: paidRec.id,
                  schoolId: school.id,
                  receiptId: paidRec.receiptId,
                  studentId: student.id,
                  studentName: student.name,
                  parentName: student.parentName,
                  busId: bus.id,
                  busCode: bus.code,
                  amount: paidRec.amountInr,
                  paymentId: paidRec.transactionId,
                  month: paidRec.billingPeriod,
                  monthKey: paidRec.monthKey,
                  cycle: paidRec.cycle,
                  method,
                  dueDate: paidRec.dueDate,
                },
                backendContext: backendOrder,
                onFirestoreSaved: (saved) => {
                  mergeRemotePayments([saved]);
                  setReceiptModalRecord(saved);
                },
              });
            } else {
              void message.error(res.error ?? 'Payment failed.');
            }
          }}
        />

        <DigitalReceiptModal
          record={receiptModalRecord}
          onClose={() => setReceiptModalRecord(null)}
        />
      </div>
    </ParentLayout>
  );
});
