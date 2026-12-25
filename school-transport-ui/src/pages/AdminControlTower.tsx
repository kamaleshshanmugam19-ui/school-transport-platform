import {
  AlertOutlined,
  ArrowRightOutlined,
  CheckCircleOutlined,
  DashboardOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FullscreenExitOutlined,
  NodeIndexOutlined,
  RocketOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  Alert as AntAlert,
  App as AntdApp,
  Button,
  Card,
  Empty,
  Flex,
  Input,
  Progress,
  Segmented,
  Select,
  Space,
  Statistic,
  Tag,
  Typography,
} from 'antd';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminLayout } from '../components/AdminLayout';
import { DriverPresenceBadge } from '../components/DriverPresenceBadge';
import { EtaBadge } from '../components/EtaBadge';
import { MapBusSearchBar } from '../components/MapBusSearchBar';
import { MapCanvas } from '../components/MapCanvas';
import { RelativeTime } from '../components/RelativeTime';
import { SafetyScoreCard } from '../components/SafetyScoreCard';
import { SCHOOL_ZONE_SPEED_LIMIT_KMH } from '../data/mockData';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useThrottledCallback } from '../hooks/useThrottledCallback';
import { isFirebaseConfigured } from '../lib/firebase';
import { optimizeRouteWithBackendFallback } from '../services/aiAnalyticsService';
import {
  calculateEtaMinutesToStop,
  subscribeToBusLocation,
  upsertBusInFirestore,
} from '../services/transportService';
import {
  computeDriverPresence,
  computeEtaStatus,
  getAssignedCountForBus,
  useT,
  useTransportStore,
} from '../store/useTransportStore';
import type { Bus, DriverPresenceStatus } from '../types/transport';

const { Text } = Typography;

type FleetFilter = 'all' | 'active' | 'stale' | 'offline';
type RouteCompareToggle = 'naive' | 'optimised' | 'both';

interface FleetBusCardProps {
  bus: Bus;
  isSelected: boolean;
  presence: DriverPresenceStatus;
  assigned: number;
  tripCompleted: boolean;
  seatLabel: string;
  onSelect: (busId: string) => void;
  onStepPing: (busId: string) => void;
}

const FleetBusCard = memo(function FleetBusCard({
  bus,
  isSelected,
  presence,
  assigned,
  tripCompleted,
  seatLabel,
  onSelect,
  onStepPing,
}: FleetBusCardProps) {
  const occupancyPct = Math.min(
    100,
    Math.round((assigned / Math.max(1, bus.capacity)) * 100),
  );
  const isOverspeed = bus.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH;

  return (
    <Card
      size="small"
      hoverable
      onClick={() => onSelect(bus.id)}
      className={`admin-bus-item${isSelected ? ' is-selected' : ''}`}
      styles={{ body: { padding: 10 } }}
    >
      <Flex justify="space-between" align="center" gap={6} wrap="wrap">
        <Space size={4}>
          <Text strong>{bus.code}</Text>
          <Tag
            color={isOverspeed ? 'error' : 'default'}
            variant={isOverspeed ? 'solid' : 'filled'}
            icon={isOverspeed ? <AlertOutlined /> : <DashboardOutlined />}
            style={{ marginInlineEnd: 0, fontSize: 10 }}
          >
            {isOverspeed ? `Overspeed ${bus.speedKmh} km/h` : `${bus.speedKmh} km/h`}
          </Tag>
        </Space>
        <Space size={4}>
          <DriverPresenceBadge status={presence} compact />
          <EtaBadge
            delayMinutes={bus.delayMinutes}
            lastPingAt={bus.lastPingAt}
            compact
          />
        </Space>
      </Flex>

      <div style={{ marginTop: 4 }}>
        <Text style={{ fontSize: 12 }}>{bus.routeName}</Text>
      </div>

      <Flex justify="space-between" align="center" style={{ marginTop: 4 }}>
        <Text type="secondary" style={{ fontSize: 11 }}>
          {bus.driverName}
        </Text>
        <Text type="secondary" style={{ fontSize: 11 }}>
          {presence === 'offline' ? (
            'Offline'
          ) : (
            <RelativeTime timestamp={bus.lastSeenAt} />
          )}
        </Text>
      </Flex>

      <div style={{ marginTop: 6 }}>
        <Flex justify="space-between" style={{ fontSize: 11 }}>
          <Text type="secondary" style={{ fontSize: 11 }}>
            {seatLabel}
          </Text>
          <Text strong style={{ fontSize: 11 }}>
            {assigned}/{bus.capacity}
          </Text>
        </Flex>
        <Progress
          percent={occupancyPct}
          size="small"
          showInfo={false}
          strokeColor={occupancyPct >= 100 ? '#dc2626' : '#1677ff'}
        />
      </div>

      {isSelected && (
        <Flex
          gap={6}
          style={{ marginTop: 6 }}
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="small"
            icon={<ThunderboltOutlined />}
            disabled={tripCompleted}
            onClick={() => onStepPing(bus.id)}
          >
            Step Ping
          </Button>
          <Tag
            color={bus.activeRouteMode === 'optimised' ? 'blue' : 'gold'}
            variant="filled"
            style={{ marginInlineEnd: 0, lineHeight: '22px' }}
          >
            ETA {bus.predictedEtaMinutes}m
          </Tag>
        </Flex>
      )}
    </Card>
  );
});

export function AdminControlTower() {
  const t = useT();
  const { message } = AntdApp.useApp();

  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const allBuses = useTransportStore((s) => s.buses);
  const allStops = useTransportStore((s) => s.stops);
  const allStudents = useTransportStore((s) => s.students);
  const trips = useTransportStore((s) => s.trips);
  const allAlerts = useTransportStore((s) => s.alerts);
  const allPayments = useTransportStore((s) => s.payments);
  const allSafetyRecords = useTransportStore((s) => s.safetyRecords);
  const statusNowMs = useTransportStore(
    (s) => Math.floor(s.nowMs / 2000) * 2000,
  );
  const selectedBusId = useTransportStore((s) => s.selectedAdminBusId);

  const setSelectedAdminBus = useTransportStore((s) => s.setSelectedAdminBus);
  const approveOptimisedRoute = useTransportStore(
    (s) => s.approveOptimisedRoute,
  );
  const acknowledgeAlert = useTransportStore((s) => s.acknowledgeAlert);
  const sendGpsPing = useTransportStore((s) => s.sendGpsPing);
  const applyRemoteBusLocation = useTransportStore(
    (s) => s.applyRemoteBusLocation,
  );

  const [fleetFilter, setFleetFilter] = useState<FleetFilter>('all');
  const [fleetSearch, setFleetSearch] = useState('');
  const debouncedFleetSearch = useDebouncedValue(fleetSearch, 200);
  const [routeViewToggle, setRouteViewToggle] =
    useState<RouteCompareToggle>('both');
  const [panelsVisible, setPanelsVisible] = useState(true);
  const [fitAllTrigger, setFitAllTrigger] = useState(0);
  const [fitBusId, setFitBusId] = useState<string | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [focusBusTrigger, setFocusBusTrigger] = useState(0);
  const [clearInspectTrigger, setClearInspectTrigger] = useState(0);

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? schools[0],
    [schools, selectedSchoolId],
  );
  const buses = useMemo(
    () => allBuses.filter((b) => b.schoolId === activeSchool.id),
    [allBuses, activeSchool.id],
  );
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

  const kpis = useMemo(() => {
    let onTime = 0;
    buses.forEach((b) => {
      if (
        computeEtaStatus(b.delayMinutes, b.lastPingAt, statusNowMs) ===
        'on_time'
      ) {
        onTime += 1;
      }
    });
    const busIdSet = new Set(buses.map((b) => b.id));
    const activeTrips = Object.values(trips).filter(
      (tr) => busIdSet.has(tr.busId) && tr.status === 'in_progress',
    ).length;
    const pendingFeesInr = payments
      .filter(
        (p) =>
          p.status === 'pending' ||
          p.status === 'overdue' ||
          p.status === 'failed',
      )
      .reduce((acc, p) => acc + p.amountInr, 0);
    const onTimeRatePct =
      buses.length > 0 ? Math.round((onTime / buses.length) * 100) : 100;
    const skippedTodayCount = students.filter(
      (s) => s.leaveRequest?.isAbsentToday,
    ).length;
    const overspeedCount = buses.filter(
      (b) => b.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH,
    ).length;
    return {
      totalStudents: students.length,
      totalBuses: buses.length,
      activeTrips,
      pendingFeesInr,
      onTimeRatePct,
      skippedTodayCount,
      overspeedCount,
    };
  }, [buses, students, trips, payments, statusNowMs]);

  const filteredBuses = useMemo(() => {
    const q = debouncedFleetSearch.trim().toLowerCase();
    return buses.filter((b) => {
      if (
        fleetFilter !== 'all' &&
        computeDriverPresence(
          b.driverStatus,
          b.lastSeenAt,
          trips[b.id]?.status,
          statusNowMs,
        ) !== fleetFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        b.code.toLowerCase().includes(q) ||
        b.routeName.toLowerCase().includes(q) ||
        b.driverName.toLowerCase().includes(q)
      );
    });
  }, [buses, trips, fleetFilter, debouncedFleetSearch, statusNowMs]);

  const seatCountByBus = useMemo(() => {
    const map: Record<string, number> = {};
    buses.forEach((b) => {
      map[b.id] = getAssignedCountForBus(students, b.id);
    });
    return map;
  }, [buses, students]);

  const selectedBus = useMemo(
    () => buses.find((b) => b.id === selectedBusId) ?? buses[0] ?? null,
    [buses, selectedBusId],
  );
  const selectedBusStops = useMemo(
    () =>
      selectedBus
        ? stops
            .filter((s) => s.busId === selectedBus.id)
            .sort((a, b) => a.sequence - b.sequence)
        : [],
    [stops, selectedBus],
  );
  const targetStopForEta = useMemo(() => {
    if (!selectedBus || selectedBusStops.length === 0) return null;
    if (selectedStopId) {
      const explicit = selectedBusStops.find((s) => s.id === selectedStopId);
      if (explicit) return explicit;
    }
    return (
      selectedBusStops.find((s) => s.id === selectedBus.nextStopId) ??
      selectedBusStops[0]
    );
  }, [selectedBus, selectedBusStops, selectedStopId]);

  const selectedBusPresence = useMemo(
    () =>
      selectedBus
        ? computeDriverPresence(
            selectedBus.driverStatus,
            selectedBus.lastSeenAt,
            trips[selectedBus.id]?.status,
            statusNowMs,
          )
        : 'offline',
    [selectedBus, trips, statusNowMs],
  );

  const selectedStopLiveEta = useMemo(() => {
    if (!selectedBus || !targetStopForEta) return null;
    return calculateEtaMinutesToStop(
      selectedBus.coordinates,
      targetStopForEta.coordinates,
      selectedBus.speedKmh,
    );
  }, [selectedBus, targetStopForEta]);

  // Direct RTDB subscription on selected bus locations/${busId}
  useEffect(() => {
    if (!isFirebaseConfigured || !selectedBus?.id) return undefined;
    return subscribeToBusLocation(
      selectedBus.id,
      (loc) => {
        if (loc) applyRemoteBusLocation(loc);
      },
      () => {},
    );
  }, [selectedBus?.id, applyRemoteBusLocation]);
  const selectedSafetyRecord = useMemo(
    () =>
      selectedBus
        ? allSafetyRecords.find((r) => r.busId === selectedBus.id) ?? null
        : null,
    [allSafetyRecords, selectedBus],
  );

  const distSaved = selectedBus
    ? (
        selectedBus.naiveMetrics.distanceKm -
        selectedBus.optimisedMetrics.distanceKm
      ).toFixed(1)
    : '0.0';
  const timeSaved = selectedBus
    ? selectedBus.naiveMetrics.durationMin -
      selectedBus.optimisedMetrics.durationMin
    : 0;

  const delayAlerts = useMemo(
    () =>
      alerts.filter(
        (a) =>
          a.category === 'delay' ||
          a.category === 'stale' ||
          a.category === 'anomaly' ||
          a.category === 'overspeed' ||
          a.category === 'breakdown',
      ),
    [alerts],
  );

  const handleSelectBus = useCallback(
    (busId: string) => {
      setSelectedAdminBus(busId);
      setFitBusId(busId);
      setFitAllTrigger((n) => n + 1);
    },
    [setSelectedAdminBus],
  );

  const handleFitAllFleet = useCallback(() => {
    setSelectedAdminBus(null);
    setFitBusId(null);
    setClearInspectTrigger((n) => n + 1);
    setFitAllTrigger((n) => n + 1);
  }, [setSelectedAdminBus]);

  const handleSearchSelectBus = useCallback(
    (bus: Bus) => {
      setSelectedAdminBus(bus.id);
      setFitBusId(bus.id);
      setFocusBusTrigger((n) => n + 1);
    },
    [setSelectedAdminBus],
  );

  const handleThrottledStepPing = useThrottledCallback(
    (busId: string) => sendGpsPing(busId, 'manual'),
    350,
  );

  return (
    <AdminLayout fullBleed>
      <div className="admin-kpi-ribbon">
        <div className="admin-kpi-card">
          <Statistic
            title={t('admin.totalStudents')}
            value={kpis.totalStudents}
            styles={{ content: { fontSize: 18, fontWeight: 700 } }}
          />
        </div>
        <div className="admin-kpi-card">
          <Statistic
            title={t('admin.totalBuses')}
            value={kpis.totalBuses}
            styles={{ content: { fontSize: 18, fontWeight: 700 } }}
          />
        </div>
        <div className="admin-kpi-card">
          <Statistic
            title={t('admin.activeTrips')}
            value={kpis.activeTrips}
            suffix={`/ ${kpis.totalBuses}`}
            styles={{
              content: { fontSize: 18, fontWeight: 700, color: '#2563eb' },
            }}
          />
        </div>
        <div className="admin-kpi-card">
          <Statistic
            title={t('admin.pendingFees')}
            value={kpis.pendingFeesInr}
            prefix="₹"
            styles={{
              content: { fontSize: 18, fontWeight: 700, color: '#d97706' },
            }}
          />
        </div>
        <div className="admin-kpi-card">
          <Statistic
            title={t('admin.onTimeRate')}
            value={kpis.onTimeRatePct}
            suffix="%"
            styles={{
              content: { fontSize: 18, fontWeight: 700, color: '#16a34a' },
            }}
          />
        </div>
        <div className="admin-kpi-card">
          <Statistic
            title={t('admin.skippedToday')}
            value={kpis.skippedTodayCount}
            styles={{
              content: {
                fontSize: 18,
                fontWeight: 700,
                color: kpis.skippedTodayCount > 0 ? '#7c3aed' : '#64748b',
              },
            }}
          />
        </div>
        <div className="admin-kpi-card">
          <Flex justify="space-between" align="center" gap={6}>
            <Statistic
              title={t('admin.overspeedAlert')}
              value={kpis.overspeedCount}
              styles={{
                content: {
                  fontSize: 18,
                  fontWeight: 700,
                  color: kpis.overspeedCount > 0 ? '#dc2626' : '#16a34a',
                },
              }}
            />
            <Link to="/admin/safety">
              <Tag color={kpis.overspeedCount > 0 ? 'error' : 'blue'} variant="filled">
                Safety <ArrowRightOutlined />
              </Tag>
            </Link>
          </Flex>
        </div>
      </div>

      <div className="admin-tower-viewport">
        <MapCanvas
          buses={buses}
          stops={stops}
          selectedBusId={selectedBus?.id ?? null}
          highlightedStopId={targetStopForEta?.id ?? null}
          compareMode={routeViewToggle}
          fitBusId={
            fitBusId && buses.some((b) => b.id === fitBusId) ? fitBusId : null
          }
          recenterTrigger={fitAllTrigger}
          focusBusTrigger={focusBusTrigger}
          clearInspectTrigger={clearInspectTrigger}
          onSelectBus={handleSelectBus}
          schoolLocation={activeSchool.coordinates}
          schoolLabel={activeSchool.shortName}
          height="100%"
          fitPadding={80}
          toolbarVariant="admin"
        />

        <div className="admin-map-controls">
          <Button
            size="small"
            icon={<FullscreenExitOutlined />}
            onClick={handleFitAllFleet}
          >
            {t('admin.fitAllBuses')}
          </Button>
          <Button
            size="small"
            icon={panelsVisible ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            onClick={() => setPanelsVisible((v) => !v)}
          >
            {panelsVisible ? t('admin.hidePanels') : t('admin.showPanels')}
          </Button>
        </div>

        {panelsVisible && (
          <aside className="admin-floating-panel admin-left-panel">
            <Flex
              align="center"
              justify="space-between"
              wrap="wrap"
              gap={8}
              style={{ marginBottom: 8 }}
            >
              <Text strong style={{ fontSize: 14 }}>
                {t('admin.liveFleet')} ({buses.length})
              </Text>
              <Segmented<FleetFilter>
                size="small"
                value={fleetFilter}
                onChange={setFleetFilter}
                options={[
                  { label: t('common.all'), value: 'all' },
                  { label: t('presence.active'), value: 'active' },
                  { label: t('presence.stale'), value: 'stale' },
                  { label: t('presence.offline'), value: 'offline' },
                ]}
              />
            </Flex>

            <div style={{ marginBottom: 8 }}>
              <MapBusSearchBar
                buses={buses}
                selectedBusId={selectedBus?.id ?? null}
                onSelectBus={handleSearchSelectBus}
                onClear={handleFitAllFleet}
              />
            </div>

            <Input.Search
              size="small"
              allowClear
              placeholder="Search bus, route, or driver..."
              value={fleetSearch}
              onChange={(e) => setFleetSearch(e.target.value)}
              style={{ marginBottom: 8 }}
            />

            <div className="admin-panel-scroll">
              <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                {filteredBuses.length === 0 ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="No buses match this filter"
                  />
                ) : (
                  filteredBuses.map((bus) => {
                    const trip = trips[bus.id];
                    const presence = computeDriverPresence(
                      bus.driverStatus,
                      bus.lastSeenAt,
                      trip?.status,
                      statusNowMs,
                    );
                    return (
                      <FleetBusCard
                        key={bus.id}
                        bus={bus}
                        isSelected={bus.id === selectedBus?.id}
                        presence={presence}
                        assigned={seatCountByBus[bus.id] ?? 0}
                        tripCompleted={trip?.status === 'completed'}
                        seatLabel={t('admin.seatUtilisation')}
                        onSelect={handleSelectBus}
                        onStepPing={handleThrottledStepPing}
                      />
                    );
                  })
                )}
              </Space>
            </div>
          </aside>
        )}

        {panelsVisible && (
          <aside className="admin-floating-panel admin-right-panel">
            <Flex
              align="center"
              justify="space-between"
              style={{ marginBottom: 8 }}
            >
              <Space size={6}>
                <NodeIndexOutlined style={{ color: '#1677ff' }} />
                <Text strong style={{ fontSize: 14 }}>
                  {t('admin.routeStudio')}
                  {selectedBus ? ` (${selectedBus.code})` : ''}
                </Text>
              </Space>
              <Link to="/admin/ai-optimisation" style={{ fontSize: 12 }}>
                AI <ArrowRightOutlined />
              </Link>
            </Flex>

            {selectedBus ? (
              <>
                <Segmented<RouteCompareToggle>
                  block
                  size="small"
                  value={routeViewToggle}
                  onChange={setRouteViewToggle}
                  style={{ marginBottom: 10 }}
                  options={[
                    { label: 'Naive/Original', value: 'naive' },
                    { label: 'OR-Tools', value: 'optimised' },
                    { label: 'Both', value: 'both' },
                  ]}
                />

                <div className="admin-panel-scroll">
                  <Space
                    orientation="vertical"
                    size={10}
                    style={{ width: '100%' }}
                  >
                    <div className="route-compare-grid">
                      <div className="route-compare-col is-naive">
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          Naive / Original
                        </Text>
                        <div>
                          <Text strong style={{ fontSize: 13 }}>
                            {selectedBus.naiveMetrics.distanceKm} km ·{' '}
                            {selectedBus.naiveMetrics.durationMin}m
                          </Text>
                        </div>
                      </div>
                      <div className="route-compare-col is-optimised">
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          OR-Tools Optimised
                        </Text>
                        <div>
                          <Text
                            strong
                            style={{ fontSize: 13, color: 'var(--ai-violet-text)' }}
                          >
                            {selectedBus.optimisedMetrics.distanceKm} km ·{' '}
                            {selectedBus.optimisedMetrics.durationMin}m
                          </Text>
                        </div>
                        <Text type="success" style={{ fontSize: 11 }}>
                          -{distSaved} km · -{timeSaved} min
                        </Text>
                      </div>
                    </div>

                    {targetStopForEta && selectedStopLiveEta && (
                      <Card
                        size="small"
                        variant="outlined"
                        styles={{ body: { padding: 10 } }}
                        style={{ borderRadius: 10 }}
                      >
                        <Flex
                          justify="space-between"
                          align="center"
                          wrap="wrap"
                          gap={6}
                          style={{ marginBottom: 6 }}
                        >
                          <DriverPresenceBadge
                            status={selectedBusPresence}
                            compact
                          />
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            {t('driver.lastUpdated')}:{' '}
                            <RelativeTime timestamp={selectedBus.lastPingAt} />
                          </Text>
                        </Flex>
                        <Select
                          size="small"
                          style={{ width: '100%', marginBottom: 6 }}
                          value={targetStopForEta.id}
                          onChange={setSelectedStopId}
                          aria-label={t('eta.computedEta')}
                          options={selectedBusStops.map((st) => ({
                            value: st.id,
                            label: `#${st.sequence} ${st.name}`,
                          }))}
                        />
                        <Flex justify="space-between" align="center">
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            {t('eta.computedEta')}:{' '}
                            <strong>{selectedStopLiveEta.distanceKm} km</strong>
                          </Text>
                          <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
                            ~{selectedStopLiveEta.etaMinutes} min
                          </Tag>
                        </Flex>
                      </Card>
                    )}

                    {selectedBus.approvalStatus === 'pending' ? (
                      <Button
                        type="primary"
                        block
                        icon={<RocketOutlined />}
                        onClick={() => {
                          approveOptimisedRoute(selectedBus.id);
                          setRouteViewToggle('optimised');
                          if (isFirebaseConfigured) {
                            void upsertBusInFirestore({
                              id: selectedBus.id,
                              activeRouteMode: 'optimised',
                              approvalStatus: 'approved',
                            }).catch(() => {});
                          }
                          void optimizeRouteWithBackendFallback({
                            bus: selectedBus,
                            stops: selectedBusStops,
                            applyChanges: true,
                          });
                          message.success(
                            `Approved & applied OR-Tools route for ${selectedBus.code}.`,
                          );
                        }}
                      >
                        {t('admin.approveApply')}
                      </Button>
                    ) : (
                      <AntAlert
                        type="success"
                        showIcon
                        title={`OR-Tools route active on ${selectedBus.code}`}
                      />
                    )}

                    {selectedSafetyRecord && (
                      <SafetyScoreCard
                        bus={selectedBus}
                        record={selectedSafetyRecord}
                        compact
                      />
                    )}

                    <div>
                      <Text
                        strong
                        style={{
                          fontSize: 12,
                          display: 'block',
                          marginBottom: 6,
                        }}
                      >
                        Delay &amp; Telemetry Alerts
                      </Text>
                      <Space
                        orientation="vertical"
                        size={6}
                        style={{ width: '100%' }}
                      >
                        {delayAlerts.slice(0, 5).map((alert) => (
                          <div
                            key={alert.dedupeKey}
                            className="ping-feed-row"
                            style={{
                              opacity: alert.acknowledged ? 0.55 : 1,
                              borderLeft: `3px solid ${
                                alert.severity === 'error'
                                  ? '#dc2626'
                                  : '#d97706'
                              }`,
                            }}
                          >
                            <Flex
                              justify="space-between"
                              align="flex-start"
                              gap={6}
                            >
                              <div>
                                <Text strong style={{ fontSize: 11 }}>
                                  {alert.title}
                                </Text>
                                <div>
                                  <Text
                                    type="secondary"
                                    style={{ fontSize: 11 }}
                                  >
                                    {alert.detail}
                                  </Text>
                                </div>
                              </div>
                              {!alert.acknowledged && (
                                <Button
                                  size="small"
                                  type="text"
                                  icon={<CheckCircleOutlined />}
                                  onClick={() => acknowledgeAlert(alert.id)}
                                />
                              )}
                            </Flex>
                          </div>
                        ))}
                      </Space>
                    </div>
                  </Space>
                </div>
              </>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="No buses assigned to this campus yet"
              />
            )}
          </aside>
        )}
      </div>
    </AdminLayout>
  );
}
