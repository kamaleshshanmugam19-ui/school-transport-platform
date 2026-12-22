import {
  ClockCircleOutlined,
  HistoryOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Row,
  Segmented,
  Select,
  Slider,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useMemo, useState } from 'react';
import { AdminLayout } from '../components/AdminLayout';
import { MapCanvas } from '../components/MapCanvas';
import { SCHOOL_ZONE_SPEED_LIMIT_KMH } from '../data/mockData';
import { useT, useTransportStore } from '../store/useTransportStore';
import type { Bus, TripStopArrivalEvent } from '../types/transport';

const { Title, Text } = Typography;

type ReplaySpeed = 1 | 2 | 4;

export function AdminTripHistory() {
  const t = useT();

  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const allBuses = useTransportStore((s) => s.buses);
  const allStops = useTransportStore((s) => s.stops);
  const allReplays = useTransportStore((s) => s.historicalReplays);
  const statusNowMs = useTransportStore(
    (s) => Math.floor(s.nowMs / 5000) * 5000,
  );

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? schools[0],
    [schools, selectedSchoolId],
  );
  const replays = useMemo(
    () => allReplays.filter((r) => r.schoolId === activeSchool.id),
    [allReplays, activeSchool.id],
  );

  const [selectedReplayId, setSelectedReplayId] = useState<string>('');
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<ReplaySpeed>(1);

  const selectedReplay = useMemo(
    () => replays.find((r) => r.id === selectedReplayId) ?? replays[0] ?? null,
    [replays, selectedReplayId],
  );

  const maxFrame = selectedReplay
    ? Math.max(0, selectedReplay.points.length - 1)
    : 0;
  const clampedFrame = Math.min(frameIndex, maxFrame);
  const currentPoint = selectedReplay?.points[clampedFrame] ?? null;

  // Strict timer cleanup prevents memory leaks across unmount and speed changes
  useEffect(() => {
    if (!isPlaying || !selectedReplay || maxFrame === 0) return;

    const stepMs = Math.max(220, Math.round(1050 / playbackSpeed));
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => {
        if (prev >= maxFrame) {
          setIsPlaying(false);
          return maxFrame;
        }
        return prev + 1;
      });
    }, stepMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, playbackSpeed, selectedReplay, maxFrame]);

  const baseBus = useMemo(
    () =>
      selectedReplay
        ? allBuses.find((b) => b.id === selectedReplay.busId) ?? null
        : null,
    [allBuses, selectedReplay],
  );

  const playbackBusList = useMemo<Bus[]>(() => {
    if (!baseBus || !currentPoint || !selectedReplay) return [];
    const remainingMin = Math.max(
      0,
      Math.round(
        ((maxFrame - currentPoint.index) / Math.max(1, maxFrame)) * 52,
      ),
    );
    return [
      {
        ...baseBus,
        coordinates: { lat: currentPoint.lat, lng: currentPoint.lng },
        headingDeg: currentPoint.headingDeg,
        speedKmh: currentPoint.speedKmh,
        delayMinutes: currentPoint.delayMinutes,
        driverStatus: 'active',
        lastPingAt: statusNowMs,
        lastSeenAt: statusNowMs,
        etaToDestinationMinutes: remainingMin,
        predictedEtaMinutes: remainingMin,
      },
    ];
  }, [baseBus, currentPoint, selectedReplay, maxFrame, statusNowMs]);

  const replayStops = useMemo(
    () =>
      selectedReplay
        ? allStops
            .filter((s) => s.busId === selectedReplay.busId)
            .sort((a, b) => a.sequence - b.sequence)
        : [],
    [allStops, selectedReplay],
  );

  const latePointCount = useMemo(
    () =>
      selectedReplay
        ? selectedReplay.points.filter((p) => p.isLateGpsPoint).length
        : 0,
    [selectedReplay],
  );

  const sliderMarks = useMemo(() => {
    if (!selectedReplay) return {};
    const marks: Record<number, string> = {};
    selectedReplay.points.forEach((pt, idx) => {
      if (
        idx === 0 ||
        idx === selectedReplay.points.length - 1 ||
        pt.isLateGpsPoint
      ) {
        marks[idx] = pt.timestampLabel;
      }
    });
    return marks;
  }, [selectedReplay]);

  const stopColumns = useMemo<ColumnsType<TripStopArrivalEvent>>(
    () => [
      {
        title: 'Stop Name',
        dataIndex: 'stopName',
        key: 'stopName',
        render: (name: string) => <Text strong>{name}</Text>,
      },
      {
        title: 'Scheduled',
        dataIndex: 'scheduledTime',
        key: 'scheduledTime',
      },
      {
        title: 'Actual Arrival',
        dataIndex: 'actualArrivalTime',
        key: 'actualArrivalTime',
        render: (time: string) => <Text strong>{time}</Text>,
      },
      {
        title: 'Delay',
        dataIndex: 'delayMinutes',
        key: 'delayMinutes',
        render: (d: number) =>
          d > 5 ? (
            <Tag color="error" variant="filled">
              +{d} min
            </Tag>
          ) : (
            <Tag color="success" variant="filled">
              +{d} min
            </Tag>
          ),
      },
      {
        title: 'Status',
        dataIndex: 'status',
        key: 'status',
        render: (st: TripStopArrivalEvent['status']) => (
          <Tag
            color={st === 'delayed' ? 'warning' : 'success'}
            variant="filled"
          >
            {st.replace('_', ' ').toUpperCase()}
          </Tag>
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
            <Space size={8} wrap>
              <HistoryOutlined style={{ fontSize: 20, color: '#2563eb' }} />
              <Title level={4} style={{ margin: 0 }}>
                {t('playback.title')}
              </Title>
              <Tag color="purple" variant="filled">
                {t('demo.simulatedData')}
              </Tag>
            </Space>
            <div>
              <Text type="secondary" style={{ fontSize: 13 }}>
                {activeSchool.name} · Scrub completed morning runs and inspect
                delayed GPS waypoints
              </Text>
            </div>
          </div>

          {selectedReplay && (
            <Select
              style={{ minWidth: 310 }}
              value={selectedReplay.id}
              onChange={(id) => {
                setIsPlaying(false);
                setSelectedReplayId(id);
                setFrameIndex(0);
              }}
              options={replays.map((r) => ({
                value: r.id,
                label: `${r.busCode} · ${r.windowLabel} · ${r.routeName}`,
              }))}
            />
          )}
        </Flex>

        {selectedReplay && currentPoint ? (
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Card
              variant="borderless"
              className="elevated-card"
              styles={{ body: { padding: 16 } }}
            >
              <Flex
                justify="space-between"
                align="center"
                wrap="wrap"
                gap={12}
                style={{ marginBottom: 12 }}
              >
                <Space size={10} wrap>
                  <Button
                    type="primary"
                    icon={
                      isPlaying ? (
                        <PauseCircleOutlined />
                      ) : (
                        <PlayCircleOutlined />
                      )
                    }
                    onClick={() => {
                      if (!isPlaying && clampedFrame >= maxFrame) {
                        setFrameIndex(0);
                      }
                      setIsPlaying((p) => !p);
                    }}
                  >
                    {isPlaying ? 'Pause' : 'Play'}
                  </Button>
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={() => {
                      setIsPlaying(false);
                      setFrameIndex(0);
                    }}
                  >
                    Reset
                  </Button>
                  <Segmented<ReplaySpeed>
                    value={playbackSpeed}
                    onChange={(v) => setPlaybackSpeed(v)}
                    options={[
                      { label: '1x', value: 1 },
                      { label: '2x', value: 2 },
                      { label: '4x', value: 4 },
                    ]}
                  />
                </Space>

                <Space size={8} wrap>
                  <Tag color="blue" variant="filled" icon={<ClockCircleOutlined />}>
                    {currentPoint.timestampLabel} ({selectedReplay.windowLabel})
                  </Tag>
                  <Tag
                    color={
                      currentPoint.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH
                        ? 'error'
                        : 'default'
                    }
                    variant="filled"
                  >
                    {currentPoint.speedKmh} km/h
                  </Tag>
                  {currentPoint.isLateGpsPoint && (
                    <Tag color="warning" variant="solid" icon={<WarningOutlined />}>
                      Late GPS Point (+{currentPoint.delayMinutes}m)
                    </Tag>
                  )}
                </Space>
              </Flex>

              <div style={{ paddingInline: 10 }}>
                <Slider
                  min={0}
                  max={maxFrame}
                  step={1}
                  value={clampedFrame}
                  marks={sliderMarks}
                  tooltip={{
                    formatter: (val) =>
                      selectedReplay.points[val ?? 0]?.timestampLabel ?? '',
                  }}
                  onChange={(val) => {
                    setIsPlaying(false);
                    setFrameIndex(val);
                  }}
                />
              </div>

              <Alert
                type={currentPoint.isLateGpsPoint ? 'warning' : 'info'}
                showIcon
                style={{ marginTop: 18, borderRadius: 10 }}
                title={`Waypoint #${currentPoint.index + 1}/${selectedReplay.points.length} · ${currentPoint.timestampLabel} (${currentPoint.lat.toFixed(4)}, ${currentPoint.lng.toFixed(4)})`}
                description={currentPoint.note}
              />
            </Card>

            <Row gutter={[16, 16]}>
              <Col xs={24} lg={14}>
                <Card
                  variant="borderless"
                  className="elevated-card"
                  title={`Replay Map · ${selectedReplay.busCode} (${selectedReplay.driverName})`}
                  extra={
                    <Tag color="warning" variant="filled">
                      {latePointCount} late GPS markers (!)
                    </Tag>
                  }
                  styles={{ body: { padding: 12 } }}
                >
                  <MapCanvas
                    buses={playbackBusList}
                    stops={replayStops}
                    selectedBusId={selectedReplay.busId}
                    compareMode="optimised"
                    fitBusId={selectedReplay.busId}
                    playbackPoints={selectedReplay.points}
                    activePlaybackIndex={clampedFrame}
                    schoolLocation={activeSchool.coordinates}
                    schoolLabel={activeSchool.shortName}
                    height={360}
                    fitPadding={48}
                  />
                </Card>
              </Col>

              <Col xs={24} lg={10}>
                <Space
                  orientation="vertical"
                  size={16}
                  style={{ width: '100%' }}
                >
                  <Row gutter={[12, 12]}>
                    <Col span={8}>
                      <Card size="small" className="elevated-card">
                        <Statistic
                          title="Distance"
                          value={selectedReplay.totalDistanceKm}
                          suffix="km"
                          styles={{ content: { fontSize: 18, fontWeight: 700 } }}
                        />
                      </Card>
                    </Col>
                    <Col span={8}>
                      <Card size="small" className="elevated-card">
                        <Statistic
                          title="Current Speed"
                          value={currentPoint.speedKmh}
                          suffix="km/h"
                          styles={{
                            content: {
                              fontSize: 18,
                              fontWeight: 700,
                              color:
                                currentPoint.speedKmh >
                                SCHOOL_ZONE_SPEED_LIMIT_KMH
                                  ? '#dc2626'
                                  : '#2563eb',
                            },
                          }}
                        />
                      </Card>
                    </Col>
                    <Col span={8}>
                      <Card size="small" className="elevated-card">
                        <Statistic
                          title="Late GPS Pts"
                          value={latePointCount}
                          styles={{
                            content: {
                              fontSize: 18,
                              fontWeight: 700,
                              color: latePointCount > 0 ? '#d97706' : '#16a34a',
                            },
                          }}
                        />
                      </Card>
                    </Col>
                  </Row>

                  <Card
                    variant="borderless"
                    className="elevated-card"
                    title="Stop Arrival Timestamps & Delays"
                    styles={{ body: { padding: 14 } }}
                  >
                    <Table
                      rowKey="stopId"
                      size="small"
                      dataSource={selectedReplay.stopArrivals}
                      columns={stopColumns}
                      pagination={{ pageSize: 10 }}
                    />
                  </Card>
                </Space>
              </Col>
            </Row>
          </Space>
        ) : (
          <Card variant="borderless" className="elevated-card">
            <Empty description="No completed historical trip replays recorded for this campus yet." />
          </Card>
        )}
      </div>
    </AdminLayout>
  );
}
