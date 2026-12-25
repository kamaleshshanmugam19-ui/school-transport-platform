import {
  AlertOutlined,
  CheckCircleOutlined,
  NodeIndexOutlined,
  RocketOutlined,
  SwapOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Progress,
  Row,
  Segmented,
  Select,
  Space,
  Statistic,
  Switch,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AdminLayout } from '../components/AdminLayout';
import { BackendHealthBadge } from '../components/BackendHealthBadge';
import { EtaBadge } from '../components/EtaBadge';
import { MapCanvas } from '../components/MapCanvas';
import {
  FUEL_PRICE_INR_PER_LITER,
  ML_MAE_METRICS,
} from '../data/mockData';
import {
  computeLocalMaintenanceFallback,
  getMaintenancePredictionWithFallback,
  optimizeRouteWithBackendFallback,
  type MaintenancePredictionResult,
} from '../services/aiAnalyticsService';
import {
  getAssignedCountForBus,
  haversineKm,
  useT,
  useTransportStore,
} from '../store/useTransportStore';
import type { Bus, LngLatTuple } from '../types/transport';

const { Title, Text } = Typography;

type RouteToggle = 'naive' | 'optimised' | 'both';

export function AdminAiOptimisation() {
  const t = useT();
  const { message } = AntdApp.useApp();

  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const allBuses = useTransportStore((s) => s.buses);
  const allStops = useTransportStore((s) => s.stops);
  const allUnassigned = useTransportStore((s) => s.unassignedStops);
  const allStudents = useTransportStore((s) => s.students);

  const approveOptimisedRoute = useTransportStore(
    (s) => s.approveOptimisedRoute,
  );
  const rejectOptimisedRoute = useTransportStore((s) => s.rejectOptimisedRoute);
  const assignUnassignedStop = useTransportStore((s) => s.assignUnassignedStop);
  const approveBreakdownReassignment = useTransportStore(
    (s) => s.approveBreakdownReassignment,
  );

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
  const unassignedStops = useMemo(
    () => allUnassigned.filter((u) => u.schoolId === activeSchool.id),
    [allUnassigned, activeSchool.id],
  );
  const students = useMemo(
    () => allStudents.filter((s) => s.schoolId === activeSchool.id),
    [allStudents, activeSchool.id],
  );

  const [selectedBusId, setSelectedBusId] = useState<string>('bus-02');
  const [routeMode, setRouteMode] = useState<RouteToggle>('both');
  const [targetAssignBus, setTargetAssignBus] = useState<
    Record<string, string>
  >({});
  const [breakdownActive, setBreakdownActive] = useState<boolean>(false);
  const [breakdownScope, setBreakdownScope] = useState<'bus' | 'stop'>('bus');
  const [blockedStopId, setBlockedStopId] = useState<string>('');
  const [chosenBackupBusId, setChosenBackupBusId] = useState<string>('');
  const [remoteMaintenance, setRemoteMaintenance] =
    useState<MaintenancePredictionResult | null>(null);
  const [optimizingApi, setOptimizingApi] = useState(false);

  const selectedBus = useMemo(
    () => buses.find((b) => b.id === selectedBusId) ?? buses[0] ?? null,
    [buses, selectedBusId],
  );

  const busSnapshotRef = useRef(buses);
  useEffect(() => {
    busSnapshotRef.current = buses;
  }, [buses]);

  const targetMaintBusId = selectedBus?.id ?? null;
  useEffect(() => {
    if (!targetMaintBusId) return undefined;
    const targetBus = busSnapshotRef.current.find(
      (b) => b.id === targetMaintBusId,
    );
    if (!targetBus) return undefined;
    const controller = new AbortController();
    void getMaintenancePredictionWithFallback(targetBus, controller.signal).then(
      (res) => {
        if (!controller.signal.aborted) {
          setRemoteMaintenance(res);
        }
      },
    );
    return () => controller.abort();
  }, [targetMaintBusId]);

  const activeMaintenance = useMemo<MaintenancePredictionResult | null>(() => {
    if (!selectedBus) return null;
    if (remoteMaintenance && remoteMaintenance.busId === selectedBus.id) {
      return remoteMaintenance;
    }
    return {
      busId: selectedBus.id,
      source: 'fallback',
      prediction: computeLocalMaintenanceFallback(selectedBus),
    };
  }, [selectedBus, remoteMaintenance]);

  const busStops = useMemo(
    () =>
      selectedBus
        ? stops
            .filter((s) => s.busId === selectedBus.id)
            .sort((a, b) => a.sequence - b.sequence)
        : [],
    [stops, selectedBus],
  );

  const affectedStops = useMemo(() => {
    if (!breakdownActive || !selectedBus) return [];
    if (breakdownScope === 'stop') {
      const target =
        busStops.find((s) => s.id === blockedStopId) ??
        busStops.find((s) => s.status !== 'completed') ??
        busStops[busStops.length - 1];
      return target ? [target] : [];
    }
    const pending = busStops.filter((s) => s.status !== 'completed');
    return pending.length > 0 ? pending : busStops;
  }, [breakdownActive, breakdownScope, blockedStopId, busStops, selectedBus]);

  const affectedStudents = useMemo(() => {
    if (!breakdownActive || affectedStops.length === 0 || !selectedBus) {
      return [];
    }
    const stopSet = new Set(affectedStops.map((s) => s.id));
    return students.filter(
      (st) =>
        st.busId === selectedBus.id &&
        stopSet.has(st.stopId) &&
        st.boardingStatus !== 'dropped_off',
    );
  }, [breakdownActive, affectedStops, students, selectedBus]);

  const candidateBackups = useMemo(() => {
    if (!selectedBus) return [];
    const anchor =
      affectedStops[0]?.coordinates ?? selectedBus.coordinates;
    return buses
      .filter((b) => b.id !== selectedBus.id)
      .map((b) => {
        const used = getAssignedCountForBus(students, b.id);
        const freeSeats = Math.max(0, b.capacity - used);
        const distToAnchor = haversineKm(b.coordinates, anchor);
        const spanKm =
          affectedStops.length > 1
            ? haversineKm(
                affectedStops[0].coordinates,
                affectedStops[affectedStops.length - 1].coordinates,
              )
            : 0;
        const estimatedDetourKm = Number((distToAnchor + spanKm).toFixed(1));
        const fitsCapacity = freeSeats >= affectedStudents.length;
        return {
          bus: b,
          used,
          freeSeats,
          estimatedDetourKm,
          fitsCapacity,
        };
      })
      .sort((a, b) => {
        if (a.fitsCapacity !== b.fitsCapacity) {
          return a.fitsCapacity ? -1 : 1;
        }
        return a.estimatedDetourKm - b.estimatedDetourKm;
      });
  }, [selectedBus, buses, students, affectedStops, affectedStudents.length]);

  const activeBackupCandidate = useMemo(
    () =>
      candidateBackups.find((c) => c.bus.id === chosenBackupBusId) ??
      candidateBackups[0] ??
      null,
    [candidateBackups, chosenBackupBusId],
  );

  const whatIfDetourSegments = useMemo<LngLatTuple[][]>(() => {
    if (
      !breakdownActive ||
      !activeBackupCandidate ||
      affectedStops.length === 0
    ) {
      return [];
    }
    const startPt: LngLatTuple = [
      activeBackupCandidate.bus.coordinates.lng,
      activeBackupCandidate.bus.coordinates.lat,
    ];
    const stopPts: LngLatTuple[] = affectedStops.map((s) => [
      s.coordinates.lng,
      s.coordinates.lat,
    ]);
    return [[startPt, ...stopPts]];
  }, [breakdownActive, activeBackupCandidate, affectedStops]);

  const mapBuses = useMemo(() => {
    if (!selectedBus) return [];
    if (
      breakdownActive &&
      activeBackupCandidate &&
      activeBackupCandidate.bus.id !== selectedBus.id
    ) {
      return [selectedBus, activeBackupCandidate.bus];
    }
    return [selectedBus];
  }, [selectedBus, breakdownActive, activeBackupCandidate]);

  const mapStops = useMemo(() => {
    if (breakdownActive && activeBackupCandidate) {
      return stops.filter(
        (s) =>
          s.busId === selectedBus?.id ||
          s.busId === activeBackupCandidate.bus.id,
      );
    }
    return busStops;
  }, [breakdownActive, activeBackupCandidate, stops, selectedBus?.id, busStops]);

  const seatCountByBus = useMemo(() => {
    const map: Record<string, number> = {};
    buses.forEach((b) => {
      map[b.id] = getAssignedCountForBus(students, b.id);
    });
    return map;
  }, [buses, students]);

  const originalKm = selectedBus?.naiveMetrics.distanceKm ?? 0;
  const optimisedKm = selectedBus?.optimisedMetrics.distanceKm ?? 0;
  const kmSaved = Number((originalKm - optimisedKm).toFixed(1));
  const pctSaved =
    originalKm > 0 ? Math.round((kmSaved / originalKm) * 100) : 0;
  const fuelSavedLiters = selectedBus
    ? Number(
        (
          selectedBus.naiveMetrics.fuelLiters -
          selectedBus.optimisedMetrics.fuelLiters
        ).toFixed(1),
      )
    : 0;
  const fuelSavedInr = Math.round(
    fuelSavedLiters * FUEL_PRICE_INR_PER_LITER,
  );
  const timeSavedMin = selectedBus
    ? selectedBus.naiveMetrics.durationMin -
      selectedBus.optimisedMetrics.durationMin
    : 0;

  const etaColumns = useMemo<ColumnsType<Bus>>(
    () => [
      {
        title: 'Bus & Corridor',
        key: 'bus',
        render: (_, rec) => (
          <div>
            <Text strong>{rec.code}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {rec.routeName}
              </Text>
            </div>
          </div>
        ),
      },
      {
        title: 'Baseline ETA',
        dataIndex: 'baselineEtaMinutes',
        key: 'baseline',
        render: (m: number) => (
          <Text>{m === 0 ? 'Arrived' : `${m} mins`}</Text>
        ),
      },
      {
        title: 'ML Predicted ETA',
        dataIndex: 'predictedEtaMinutes',
        key: 'predicted',
        render: (m: number) => (
          <Text strong style={{ color: '#2563eb' }}>
            {m === 0 ? 'Arrived' : `${m} mins`}
          </Text>
        ),
      },
      {
        title: 'Predicted Delay',
        dataIndex: 'delayMinutes',
        key: 'delay',
        render: (d: number) =>
          d > 5 ? (
            <Tag color="error" variant="filled">
              +{d} min (&gt;5 min trigger)
            </Tag>
          ) : (
            <Tag color="success" variant="filled">
              +{d} min
            </Tag>
          ),
      },
      {
        title: 'Live Status',
        key: 'status',
        render: (_, rec) => (
          <EtaBadge
            delayMinutes={rec.delayMinutes}
            lastPingAt={rec.lastPingAt}
            compact
          />
        ),
      },
    ],
    [],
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
            <Space size={8} align="center" wrap>
              <NodeIndexOutlined style={{ fontSize: 20, color: '#2563eb' }} />
              <Title level={4} style={{ margin: 0 }}>
                {t('nav.aiStudio')}
              </Title>
              <BackendHealthBadge />
            </Space>
            <Text type="secondary" style={{ fontSize: 13 }}>
              {activeSchool.name} · OR-Tools VRP, fleet seat capacity, &amp; ML
              ETA predictions
            </Text>
          </div>

          {selectedBus && (
            <Select
              style={{ minWidth: 280 }}
              value={selectedBus.id}
              onChange={setSelectedBusId}
              options={buses.map((b) => ({
                value: b.id,
                label: `${b.code} · ${b.routeName} (${b.approvalStatus.toUpperCase()})`,
              }))}
            />
          )}
        </Flex>

        {selectedBus ? (
          <>
            <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
              <Col xs={24} lg={14}>
                <Card
                  variant="borderless"
                  className="elevated-card ai-accent-card"
                  title={
                    <Space size={8}>
                      <NodeIndexOutlined style={{ color: '#8B5CF6' }} />
                      <span>OR-Tools Route Map · {selectedBus.code}</span>
                    </Space>
                  }
                  extra={
                    <Segmented<RouteToggle>
                      size="small"
                      value={routeMode}
                      onChange={setRouteMode}
                      options={[
                        { label: 'Naive/Original', value: 'naive' },
                        { label: 'OR-Tools Optimised', value: 'optimised' },
                        { label: 'Overlay Both', value: 'both' },
                      ]}
                    />
                  }
                  styles={{ body: { padding: 12 } }}
                >
                  <MapCanvas
                    buses={mapBuses}
                    stops={mapStops}
                    selectedBusId={selectedBus.id}
                    highlightedStopId={affectedStops[0]?.id ?? null}
                    compareMode={routeMode}
                    fitBusId={breakdownActive ? null : selectedBus.id}
                    recenterTrigger={breakdownActive ? 1 : 0}
                    whatIfDetourSegments={whatIfDetourSegments}
                    schoolLocation={activeSchool.coordinates}
                    schoolLabel={activeSchool.shortName}
                    height={330}
                    fitPadding={45}
                  />
                </Card>
              </Col>

              <Col xs={24} lg={10}>
                <Card
                  variant="borderless"
                  className="elevated-card"
                  title="Route Distance & Fuel Comparison"
                  style={{ height: '100%' }}
                  styles={{ body: { padding: 16 } }}
                >
                  <Row gutter={[10, 10]} style={{ marginBottom: 12 }}>
                    <Col span={12}>
                      <Card size="small" className="compare-box-naive">
                        <Statistic
                          title="Original (Naive)"
                          value={originalKm}
                          suffix="km"
                          styles={{ content: { fontSize: 20, fontWeight: 700 } }}
                        />
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {selectedBus.naiveMetrics.durationMin} mins ·{' '}
                          {selectedBus.naiveMetrics.fuelLiters} L
                        </Text>
                      </Card>
                    </Col>
                    <Col span={12}>
                      <Card size="small" className="compare-box-opt">
                        <Statistic
                          title="OR-Tools Optimised"
                          value={optimisedKm}
                          suffix="km"
                          styles={{
                            content: {
                              fontSize: 20,
                              fontWeight: 700,
                              color: 'var(--ai-violet-text)',
                            },
                          }}
                        />
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {selectedBus.optimisedMetrics.durationMin} mins ·{' '}
                          {selectedBus.optimisedMetrics.fuelLiters} L
                        </Text>
                      </Card>
                    </Col>
                  </Row>

                  <Row gutter={[10, 10]} style={{ marginBottom: 14 }}>
                    <Col span={8}>
                      <Card size="small">
                        <Statistic
                          title="% Saved"
                          value={pctSaved}
                          suffix="%"
                          styles={{
                            content: {
                              fontSize: 18,
                              fontWeight: 700,
                              color: '#16a34a',
                            },
                          }}
                        />
                      </Card>
                    </Col>
                    <Col span={8}>
                      <Card size="small">
                        <Statistic
                          title="Time Saved"
                          value={timeSavedMin}
                          suffix="min"
                          styles={{
                            content: {
                              fontSize: 18,
                              fontWeight: 700,
                              color: '#2563eb',
                            },
                          }}
                        />
                      </Card>
                    </Col>
                    <Col span={8}>
                      <Card size="small">
                        <Statistic
                          title="Fuel Saved"
                          value={fuelSavedInr}
                          prefix="₹"
                          styles={{
                            content: {
                              fontSize: 18,
                              fontWeight: 700,
                              color: '#0d9488',
                            },
                          }}
                        />
                      </Card>
                    </Col>
                  </Row>

                  {selectedBus.approvalStatus === 'pending' ? (
                    <Flex gap={8}>
                      <Button
                        type="primary"
                        size="large"
                        block
                        loading={optimizingApi}
                        icon={<RocketOutlined />}
                        onClick={() => {
                          approveOptimisedRoute(selectedBus.id);
                          setRouteMode('optimised');
                          setOptimizingApi(true);
                          void optimizeRouteWithBackendFallback({
                            bus: selectedBus,
                            stops: busStops,
                            applyChanges: true,
                          }).then((res) => {
                            setOptimizingApi(false);
                            if (res.source === 'backend' && res.data) {
                              void message.success(
                                `Backend optimizer synced (-${res.data.distance_saved_km} km, ${res.data.delay_adjusted_duration_min} min ETA).`,
                              );
                            }
                          });
                          message.success(
                            `Approved & applied OR-Tools route for ${selectedBus.code} (-${kmSaved} km).`,
                          );
                        }}
                      >
                        {t('admin.approveApply')}
                      </Button>
                      <Button
                        size="large"
                        onClick={() => {
                          rejectOptimisedRoute(selectedBus.id);
                          setRouteMode('naive');
                        }}
                      >
                        Keep Naive
                      </Button>
                    </Flex>
                  ) : (
                    <Alert
                      type={
                        selectedBus.approvalStatus === 'approved'
                          ? 'success'
                          : 'info'
                      }
                      showIcon
                      title={
                        selectedBus.approvalStatus === 'approved'
                          ? `OR-Tools route is active on ${selectedBus.code}`
                          : `Original route retained on ${selectedBus.code}`
                      }
                    />
                  )}
                </Card>
              </Col>
            </Row>

            <Row gutter={[16, 16]}>
              <Col xs={24} lg={10}>
                <Card
                  variant="borderless"
                  className="elevated-card"
                  title="Bus Capacity Optimisation & Unassigned Stops"
                  styles={{ body: { padding: 16 } }}
                >
                  <Space
                    orientation="vertical"
                    size={10}
                    style={{ width: '100%' }}
                  >
                    {buses.map((b) => {
                      const used = seatCountByBus[b.id] ?? 0;
                      const pct = Math.min(
                        100,
                        Math.round((used / Math.max(1, b.capacity)) * 100),
                      );
                      const isFull = used >= b.capacity;
                      return (
                        <div key={b.id}>
                          <Flex justify="space-between" align="center">
                            <Space size={6}>
                              <Text strong style={{ fontSize: 12 }}>
                                {b.code}
                              </Text>
                              <Text type="secondary" style={{ fontSize: 11 }}>
                                {b.routeName}
                              </Text>
                            </Space>
                            <Space size={6}>
                              {isFull && (
                                <Tag
                                  color="error"
                                  variant="filled"
                                  icon={<WarningOutlined />}
                                  style={{ marginInlineEnd: 0, fontSize: 10 }}
                                >
                                  AT CAPACITY
                                </Tag>
                              )}
                              <Text strong style={{ fontSize: 12 }}>
                                {used}/{b.capacity}
                              </Text>
                            </Space>
                          </Flex>
                          <Progress
                            percent={pct}
                            size="small"
                            strokeColor={
                              isFull
                                ? '#dc2626'
                                : pct >= 75
                                  ? '#d97706'
                                  : '#1677ff'
                            }
                          />
                        </div>
                      );
                    })}

                    <div style={{ marginTop: 8 }}>
                      <Text strong style={{ fontSize: 12 }}>
                        Unassigned Stops ({unassignedStops.length})
                      </Text>
                      <Space
                        orientation="vertical"
                        size={8}
                        style={{ width: '100%', marginTop: 8 }}
                      >
                        {unassignedStops.map((u) => {
                          const chosenBus =
                            targetAssignBus[u.id] ?? buses[0]?.id;
                          return (
                            <Card
                              key={u.id}
                              size="small"
                              className="unassigned-stop-card"
                              styles={{ body: { padding: 10 } }}
                            >
                              <Flex
                                justify="space-between"
                                align="center"
                                wrap="wrap"
                                gap={6}
                              >
                                <div>
                                  <Text strong style={{ fontSize: 12 }}>
                                    {u.name} ({u.area})
                                  </Text>
                                  <div>
                                    <Text
                                      type="secondary"
                                      style={{ fontSize: 11 }}
                                    >
                                      {u.pendingStudents} waiting · {u.reason}
                                    </Text>
                                  </div>
                                </div>
                                <Space size={6}>
                                  <Select
                                    size="small"
                                    style={{ width: 115 }}
                                    value={chosenBus}
                                    onChange={(val) =>
                                      setTargetAssignBus((prev) => ({
                                        ...prev,
                                        [u.id]: val,
                                      }))
                                    }
                                    options={buses.map((b) => ({
                                      value: b.id,
                                      label: b.code,
                                    }))}
                                  />
                                  <Button
                                    size="small"
                                    type="primary"
                                    onClick={() => {
                                      if (!chosenBus) return;
                                      const res = assignUnassignedStop(
                                        u.id,
                                        chosenBus,
                                      );
                                      if (res.ok) {
                                        message.success(
                                          `Assigned ${u.name} to bus.`,
                                        );
                                      } else {
                                        message.error(res.error);
                                      }
                                    }}
                                  >
                                    Assign
                                  </Button>
                                </Space>
                              </Flex>
                            </Card>
                          );
                        })}
                      </Space>
                    </div>
                  </Space>
                </Card>
              </Col>

              <Col xs={24} lg={14}>
                <Space
                  orientation="vertical"
                  size={16}
                  style={{ width: '100%' }}
                >
                  <Card
                    variant="borderless"
                    className="elevated-card ai-accent-card"
                    title={
                      <Space size={6}>
                        <ThunderboltOutlined style={{ color: '#8B5CF6' }} />
                        <span>MAE Comparison: ML Model vs Baseline</span>
                      </Space>
                    }
                    extra={
                      <Tag color="purple" variant="filled">
                        {ML_MAE_METRICS.sampleWindows.toLocaleString()} trip
                        windows
                      </Tag>
                    }
                    styles={{ body: { padding: 16 } }}
                  >
                    <Row gutter={[12, 12]}>
                      <Col xs={24} sm={8}>
                        <Card size="small" className="mae-box-ml">
                          <Statistic
                            title="ML ETA Model MAE"
                            value={ML_MAE_METRICS.mlMaeMinutes}
                            suffix="min"
                            styles={{
                              content: {
                                fontSize: 22,
                                fontWeight: 800,
                                color: 'var(--ai-violet-text)',
                              },
                            }}
                          />
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            {ML_MAE_METRICS.mlModelName}
                          </Text>
                        </Card>
                      </Col>
                      <Col xs={24} sm={8}>
                        <Card size="small">
                          <Statistic
                            title="Baseline MAE"
                            value={ML_MAE_METRICS.baselineMaeMinutes}
                            suffix="min"
                            styles={{
                              content: { fontSize: 22, fontWeight: 700 },
                            }}
                          />
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            {ML_MAE_METRICS.baselineName}
                          </Text>
                        </Card>
                      </Col>
                      <Col xs={24} sm={8}>
                        <Card size="small" className="mae-box-gain">
                          <Statistic
                            title="Error Reduction"
                            value={ML_MAE_METRICS.improvementPct}
                            suffix="%"
                            styles={{
                              content: {
                                fontSize: 22,
                                fontWeight: 800,
                                color: '#16a34a',
                              },
                            }}
                          />
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            Lower arrival error variance
                          </Text>
                        </Card>
                      </Col>
                    </Row>
                  </Card>

                  <Card
                    variant="borderless"
                    className="elevated-card ai-accent-card"
                    title="Live ETA Prediction & Delay (>5 min) Triggers"
                    styles={{ body: { padding: 14 } }}
                  >
                    <Table
                      rowKey="id"
                      size="small"
                      dataSource={buses}
                      columns={etaColumns}
                      pagination={{ pageSize: 10 }}
                    />
                  </Card>

                  {activeMaintenance && (
                    <Card
                      variant="borderless"
                      className="elevated-card ai-accent-card"
                      title={
                        <Space size={8}>
                          <ToolOutlined style={{ color: '#06B6D4' }} />
                          <span>
                            Predictive Maintenance Score · {selectedBus.code}
                          </span>
                        </Space>
                      }
                      extra={
                        <Tag
                          color={
                            activeMaintenance.source === 'backend'
                              ? 'success'
                              : 'purple'
                          }
                          variant="filled"
                          style={{ marginInlineEnd: 0 }}
                        >
                          {activeMaintenance.source === 'backend'
                            ? 'API Live'
                            : 'Model Fallback'}
                        </Tag>
                      }
                      styles={{ body: { padding: 14 } }}
                    >
                      <Row gutter={[12, 12]} align="middle">
                        <Col xs={12} sm={7}>
                          <Statistic
                            title="Health Score"
                            value={activeMaintenance.prediction.health_score}
                            suffix="/ 100"
                            styles={{
                              content: {
                                fontSize: 22,
                                fontWeight: 800,
                                color:
                                  activeMaintenance.prediction.health_score >= 80
                                    ? '#10B981'
                                    : activeMaintenance.prediction.health_score >=
                                        60
                                      ? '#F59E0B'
                                      : '#EF4444',
                              },
                            }}
                          />
                        </Col>
                        <Col xs={12} sm={7}>
                          <Statistic
                            title="Until Next Service"
                            value={Math.round(
                              activeMaintenance.prediction.km_until_service,
                            )}
                            suffix="km"
                            styles={{ content: { fontSize: 20, fontWeight: 700 } }}
                          />
                        </Col>
                        <Col xs={24} sm={10}>
                          <Space
                            orientation="vertical"
                            size={4}
                            style={{ width: '100%' }}
                          >
                            <Tag
                              color={
                                activeMaintenance.prediction.risk_level === 'low'
                                  ? 'success'
                                  : activeMaintenance.prediction.risk_level ===
                                      'medium'
                                    ? 'warning'
                                    : 'error'
                              }
                              variant="filled"
                              style={{ marginInlineEnd: 0 }}
                            >
                              RISK:{' '}
                              {activeMaintenance.prediction.risk_level.toUpperCase()}
                            </Tag>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                              {activeMaintenance.prediction.recommended_action}
                            </Text>
                          </Space>
                        </Col>
                      </Row>
                    </Card>
                  )}

                  {/* Visual "What-If" Breakdown / Road Block Simulation Sandbox */}
                  <Card
                    variant="borderless"
                    className="elevated-card ai-accent-card"
                    title={
                      <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                        <Space size={8}>
                          <ToolOutlined style={{ color: '#8B5CF6' }} />
                          <span>{t('sandbox.title')}</span>
                          <Tag color="purple" variant="filled">
                            {t('demo.simulatedData')}
                          </Tag>
                        </Space>
                        <Space size={8}>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            {t('sandbox.simulateBreakdown')}
                          </Text>
                          <Switch
                            checked={breakdownActive}
                            onChange={(checked) => {
                              setBreakdownActive(checked);
                              if (checked && !blockedStopId && busStops.length > 0) {
                                const firstPending =
                                  busStops.find((s) => s.status !== 'completed') ??
                                  busStops[0];
                                setBlockedStopId(firstPending.id);
                              }
                            }}
                          />
                        </Space>
                      </Flex>
                    }
                    styles={{ body: { padding: 16 } }}
                  >
                    {!breakdownActive ? (
                      <Alert
                        type="info"
                        showIcon
                        title={`Toggle "${t('sandbox.simulateBreakdown')}" to preview automatic stop & student rescue routing for ${selectedBus.code}`}
                        description="Calculates nearest backup bus by coordinate proximity, validates remaining seats, and draws dashed purple detour links on the map above before committing."
                      />
                    ) : (
                      <Space
                        orientation="vertical"
                        size={12}
                        style={{ width: '100%' }}
                      >
                        <Flex gap={10} wrap="wrap" align="center">
                          <Segmented<'bus' | 'stop'>
                            size="small"
                            value={breakdownScope}
                            onChange={setBreakdownScope}
                            options={[
                              { label: 'Full Bus Breakdown', value: 'bus' },
                              { label: 'Single Road Block at Stop', value: 'stop' },
                            ]}
                          />
                          {breakdownScope === 'stop' && (
                            <Select
                              size="small"
                              style={{ minWidth: 210 }}
                              value={
                                affectedStops[0]?.id ?? blockedStopId
                              }
                              onChange={setBlockedStopId}
                              options={busStops.map((s) => ({
                                value: s.id,
                                label: `#${s.sequence} ${s.name}`,
                              }))}
                            />
                          )}
                          {candidateBackups.length > 0 && (
                            <Select
                              size="small"
                              style={{ minWidth: 230 }}
                              value={activeBackupCandidate?.bus.id}
                              onChange={setChosenBackupBusId}
                              options={candidateBackups.map((c) => ({
                                value: c.bus.id,
                                label: `${c.bus.code} · +${c.estimatedDetourKm}km · ${c.freeSeats} seats free`,
                              }))}
                            />
                          )}
                        </Flex>

                        {activeBackupCandidate ? (
                          <>
                            <Row gutter={[10, 10]}>
                              <Col xs={12} sm={6}>
                                <Card size="small">
                                  <Statistic
                                    title="Affected Stops"
                                    value={affectedStops.length}
                                    styles={{ content: { fontSize: 18, fontWeight: 700 } }}
                                  />
                                </Card>
                              </Col>
                              <Col xs={12} sm={6}>
                                <Card size="small">
                                  <Statistic
                                    title="Affected Students"
                                    value={affectedStudents.length}
                                    styles={{ content: { fontSize: 18, fontWeight: 700 } }}
                                  />
                                </Card>
                              </Col>
                              <Col xs={12} sm={6}>
                                <Card size="small">
                                  <Statistic
                                    title="Distance Impact"
                                    value={activeBackupCandidate.estimatedDetourKm}
                                    prefix="+"
                                    suffix="km"
                                    styles={{
                                      content: {
                                        fontSize: 18,
                                        fontWeight: 700,
                                        color: '#9333ea',
                                      },
                                    }}
                                  />
                                </Card>
                              </Col>
                              <Col xs={12} sm={6}>
                                <Card size="small">
                                  <Statistic
                                    title="Backup Capacity"
                                    value={activeBackupCandidate.freeSeats}
                                    suffix={`free`}
                                    styles={{
                                      content: {
                                        fontSize: 18,
                                        fontWeight: 700,
                                        color: activeBackupCandidate.fitsCapacity
                                          ? '#16a34a'
                                          : '#dc2626',
                                      },
                                    }}
                                  />
                                </Card>
                              </Col>
                            </Row>

                            <Alert
                              type={
                                activeBackupCandidate.fitsCapacity
                                  ? 'success'
                                  : 'error'
                              }
                              showIcon
                              icon={
                                activeBackupCandidate.fitsCapacity ? (
                                  <CheckCircleOutlined />
                                ) : (
                                  <AlertOutlined />
                                )
                              }
                              title={
                                activeBackupCandidate.fitsCapacity
                                  ? `Capacity Check Passed: ${activeBackupCandidate.bus.code} (${activeBackupCandidate.used + affectedStudents.length}/${activeBackupCandidate.bus.capacity} after transfer)`
                                  : `Insufficient Seats on ${activeBackupCandidate.bus.code}: needs ${affectedStudents.length}, only ${activeBackupCandidate.freeSeats} free`
                              }
                              description={`Stops previewed: ${affectedStops.map((s) => s.name).join(', ') || 'None'}`}
                            />

                            <Flex gap={8} justify="flex-end">
                              <Button onClick={() => setBreakdownActive(false)}>
                                {t('common.cancel')}
                              </Button>
                              <Button
                                type="primary"
                                icon={<SwapOutlined />}
                                disabled={
                                  !activeBackupCandidate.fitsCapacity ||
                                  affectedStops.length === 0
                                }
                                onClick={() => {
                                  const res = approveBreakdownReassignment({
                                    blockedBusId: selectedBus.id,
                                    targetBusId: activeBackupCandidate.bus.id,
                                    stopIds: affectedStops.map((s) => s.id),
                                    studentIds: affectedStudents.map((s) => s.id),
                                    estimatedDetourKm:
                                      activeBackupCandidate.estimatedDetourKm,
                                  });
                                  if (res.ok) {
                                    message.success(
                                      `Reassigned ${affectedStudents.length} students & ${affectedStops.length} stops to ${activeBackupCandidate.bus.code}.`,
                                    );
                                    setBreakdownActive(false);
                                  } else {
                                    message.error(res.error);
                                  }
                                }}
                              >
                                {t('sandbox.approveReassignment')}
                              </Button>
                            </Flex>
                          </>
                        ) : (
                          <Alert
                            type="warning"
                            showIcon
                            title="No alternate backup bus available on this campus."
                          />
                        )}
                      </Space>
                    )}
                  </Card>
                </Space>
              </Col>
            </Row>
          </>
        ) : (
          <Card variant="borderless" className="elevated-card">
            <Empty description="Add buses and routes to this campus to view AI optimisation analytics." />
          </Card>
        )}
      </div>
    </AdminLayout>
  );
}
