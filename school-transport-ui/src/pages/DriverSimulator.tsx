import {
  AlertOutlined,
  CarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloudSyncOutlined,
  CompassOutlined,
  DashboardOutlined,
  DisconnectOutlined,
  EnvironmentOutlined,
  IdcardOutlined,
  PhoneOutlined,
  PlayCircleOutlined,
  QrcodeOutlined,
  RadarChartOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
  StopOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
  UserOutlined,
  WarningOutlined,
  WifiOutlined,
} from '@ant-design/icons';
import {
  Alert as AntAlert,
  App as AntdApp,
  Button,
  Card,
  Col,
  Flex,
  Input,
  Modal,
  Progress,
  Row,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { DriverPresenceBadge } from '../components/DriverPresenceBadge';
import { EtaBadge } from '../components/EtaBadge';
import { MapCanvas } from '../components/MapCanvas';
import { RelativeTime } from '../components/RelativeTime';
import { RightSidebarLayout } from '../components/RightSidebarLayout';
import type { SidebarNavGroup } from '../components/RightSidebarLayout';
import { StudentQrScannerPanel } from '../components/StudentQrScannerPanel';
import { useThrottledCallback } from '../hooks/useThrottledCallback';
import { auth, isFirebaseConfigured } from '../lib/firebase';
import {
  markStudentAttendanceInFirestore,
  publishBusLocationToRtdb,
  recordQrAttendanceInFirestore,
  signOutUser,
  subscribeAttendanceFromFirestore,
  subscribeToBusLocation,
  subscribeToNotifications,
  updateBusLocation,
} from '../services/transportService';
import {
  computeDriverPresence,
  getAssignedCountForBus,
  useT,
  useTransportStore,
} from '../store/useTransportStore';
import type { BoardingStatus } from '../types/transport';

const { Title, Text } = Typography;

type DriverTab = 'dashboard' | 'trip' | 'stops' | 'simulator';

function renderDriverScore(percent?: number) {
  return <span style={{ fontSize: 14, fontWeight: 700 }}>{percent ?? 0}</span>;
}

const SimulatorCountdown = memo(function SimulatorCountdown({
  isSimulating,
  intervalSec,
  lastPingAt,
}: {
  isSimulating: boolean;
  intervalSec: number;
  lastPingAt?: number;
}) {
  const nowMs = useTransportStore((s) => s.nowMs);
  const elapsedSincePingSec = lastPingAt
    ? Math.max(0, Math.floor((nowMs - lastPingAt) / 1000))
    : 0;
  const secondsUntilNextPing = isSimulating
    ? Math.max(0, intervalSec - (elapsedSincePingSec % intervalSec))
    : intervalSec;
  const pingProgress = isSimulating
    ? Math.round(((intervalSec - secondsUntilNextPing) / intervalSec) * 100)
    : 0;

  return (
    <>
      <Progress
        percent={pingProgress}
        showInfo={false}
        size="small"
        strokeColor="#1677ff"
        style={{ marginBottom: 6 }}
      />
      <Flex
        justify="space-between"
        align="center"
        style={{ marginBottom: 12 }}
      >
        <Text type="secondary" style={{ fontSize: 12 }}>
          {isSimulating
            ? `Next ping in ${secondsUntilNextPing}s`
            : 'GPS sharing paused'}
        </Text>
        <Text type="secondary" style={{ fontSize: 11 }}>
          {lastPingAt ? <RelativeTime timestamp={lastPingAt} /> : '—'}
        </Text>
      </Flex>
    </>
  );
});

export function DriverSimulator() {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();

  const session = useTransportStore((s) => s.session);
  const schools = useTransportStore((s) => s.schools);
  const buses = useTransportStore((s) => s.buses);
  const drivers = useTransportStore((s) => s.drivers);
  const stops = useTransportStore((s) => s.stops);
  const students = useTransportStore((s) => s.students);
  const trips = useTransportStore((s) => s.trips);
  const gpsPings = useTransportStore((s) => s.gpsPings);
  const attendanceLogs = useTransportStore((s) => s.attendanceLogs);
  const offlineGpsQueue = useTransportStore((s) => s.offlineGpsQueue);
  const safetyRecords = useTransportStore((s) => s.safetyRecords);
  const lastRejectedJump = useTransportStore((s) => s.lastRejectedJump);
  const statusNowMs = useTransportStore(
    (s) => Math.floor(s.nowMs / 2000) * 2000,
  );
  const selectedBusId = useTransportStore((s) => s.selectedDriverBusId);

  const setSelectedDriverBus = useTransportStore((s) => s.setSelectedDriverBus);
  const startTrip = useTransportStore((s) => s.startTrip);
  const completeTrip = useTransportStore((s) => s.completeTrip);
  const resetTrip = useTransportStore((s) => s.resetTrip);
  const toggleSimulation = useTransportStore((s) => s.toggleSimulation);
  const sendGpsPing = useTransportStore((s) => s.sendGpsPing);
  const advanceStop = useTransportStore((s) => s.advanceStop);
  const setStudentBoardingStatus = useTransportStore(
    (s) => s.setStudentBoardingStatus,
  );
  const recordStudentAttendanceLog = useTransportStore(
    (s) => s.recordStudentAttendanceLog,
  );
  const mergeRemoteAttendance = useTransportStore(
    (s) => s.mergeRemoteAttendance,
  );
  const mergeRemoteGeofenceNotifications = useTransportStore(
    (s) => s.mergeRemoteGeofenceNotifications,
  );
  const applyRemoteBusLocation = useTransportStore(
    (s) => s.applyRemoteBusLocation,
  );
  const injectDelay = useTransportStore((s) => s.injectDelay);
  const clearDelay = useTransportStore((s) => s.clearDelay);
  const simulateStaleGps = useTransportStore((s) => s.simulateStaleGps);
  const simulateGoOffline = useTransportStore((s) => s.simulateGoOffline);
  const reconnectAndSync = useTransportStore((s) => s.reconnectAndSync);
  const setDriverConnectivity = useTransportStore(
    (s) => s.setDriverConnectivity,
  );
  const simulateImpossibleGpsJump = useTransportStore(
    (s) => s.simulateImpossibleGpsJump,
  );
  const dismissJumpNotice = useTransportStore((s) => s.dismissJumpNotice);
  const toggleDriverAvailability = useTransportStore(
    (s) => s.toggleDriverAvailability,
  );
  const triggerDriverSos = useTransportStore((s) => s.triggerDriverSos);
  const logout = useTransportStore((s) => s.logout);

  const activeTab: DriverTab = useMemo(() => {
    if (location.pathname.endsWith('/trip')) return 'trip';
    if (location.pathname.endsWith('/stops')) return 'stops';
    if (location.pathname.endsWith('/simulator')) return 'simulator';
    return 'dashboard';
  }, [location.pathname]);

  const setActiveTab = useCallback(
    (tab: DriverTab) => {
      navigate(tab === 'dashboard' ? '/driver' : `/driver/${tab}`);
    },
    [navigate],
  );

  const [searchParams, setSearchParams] = useSearchParams();
  const urlScanStudentId = searchParams.get('scanStudentId')?.trim() || '';
  const urlScanBusId = searchParams.get('busId')?.trim() || '';

  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [urlStopOverride, setUrlStopOverride] = useState<string | null>(null);
  const [urlScanSubmitting, setUrlScanSubmitting] = useState(false);
  const [sosModalOpen, setSosModalOpen] = useState(false);
  const [sosKind, setSosKind] = useState<
    'breakdown' | 'emergency_sos' | 'medical'
  >('breakdown');
  const [sosNote, setSosNote] = useState('');
  const [gpsWatchError, setGpsWatchError] = useState<string | null>(null);
  const [gpsWatchLive, setGpsWatchLive] = useState(false);
  const [lastLivePushAt, setLastLivePushAt] = useState<number | null>(null);
  const lastGeoPushRef = useRef<number>(0);
  const latestHeadingRef = useRef<number>(0);

  const bus = useMemo(
    () => buses.find((b) => b.id === selectedBusId) ?? buses[0],
    [buses, selectedBusId],
  );
  const school = useMemo(
    () => schools.find((s) => s.id === bus.schoolId) ?? schools[0],
    [schools, bus.schoolId],
  );
  const driver = useMemo(
    () =>
      drivers.find((d) => d.id === bus.driverId) ??
      drivers.find((d) => d.assignedBusId === bus.id) ??
      drivers[0],
    [drivers, bus.driverId, bus.id],
  );
  const trip = trips[bus.id];
  const busStops = useMemo(
    () =>
      stops
        .filter((s) => s.busId === bus.id)
        .sort((a, b) => a.sequence - b.sequence),
    [stops, bus.id],
  );
  const nextStop = busStops.find((s) => s.status === 'next') ?? null;
  const busStudents = useMemo(
    () => students.filter((s) => s.busId === bus.id),
    [students, bus.id],
  );
  const busPings = useMemo(
    () => gpsPings.filter((p) => p.busId === bus.id).slice(0, 8),
    [gpsPings, bus.id],
  );
  const queuedPings = useMemo(
    () => offlineGpsQueue.filter((p) => p.busId === bus.id),
    [offlineGpsQueue, bus.id],
  );
  const presence = computeDriverPresence(
    bus.driverStatus,
    bus.lastSeenAt,
    trip?.status,
    statusNowMs,
  );
  const singleBusList = useMemo(() => [bus], [bus]);
  const jumpNotice = lastRejectedJump[bus.id] ?? null;

  const throttledSendPing = useThrottledCallback(
    (busId: string) => sendGpsPing(busId, 'manual'),
    350,
  );
  const throttledAdvanceStop = useThrottledCallback(
    (busId: string) => advanceStop(busId),
    400,
  );
  const throttledSimJump = useThrottledCallback(
    (busId: string) => simulateImpossibleGpsJump(busId),
    400,
  );

  const handleReconnectAndSync = useCallback(() => {
    const { syncedCount } = reconnectAndSync(bus.id);
    void message.success(
      `Syncing ${syncedCount} queued GPS pings to history...`,
    );
  }, [reconnectAndSync, bus.id, message]);

  const handlePresenceSelect = (mode: 'active' | 'online' | 'offline') => {
    if (mode === 'offline') {
      simulateGoOffline(bus.id);
      return;
    }
    if (presence === 'offline') {
      const { syncedCount } = reconnectAndSync(bus.id);
      if (mode === 'online') {
        setDriverConnectivity(bus.id, 'online');
      }
      if (syncedCount > 0) {
        void message.success(
          `Syncing ${syncedCount} queued GPS pings to history...`,
        );
      }
      return;
    }
    if (mode === 'active') {
      if (trip?.status === 'not_started') {
        startTrip(bus.id);
      } else {
        setDriverConnectivity(bus.id, 'active');
      }
      return;
    }
    setDriverConnectivity(bus.id, 'online');
  };

  const assignedSeats = useMemo(
    () => getAssignedCountForBus(students, bus.id),
    [students, bus.id],
  );
  const { boardedCount, droppedCount, absentCount, skippedByParentCount } =
    useMemo(() => {
      let boarded = 0;
      let dropped = 0;
      let absent = 0;
      let skippedByParent = 0;
      busStudents.forEach((s) => {
        if (s.leaveRequest?.isAbsentToday) skippedByParent += 1;
        if (s.boardingStatus === 'boarded') boarded += 1;
        else if (s.boardingStatus === 'dropped_off') dropped += 1;
        else if (s.boardingStatus === 'absent') absent += 1;
      });
      return {
        boardedCount: boarded,
        droppedCount: dropped,
        absentCount: absent,
        skippedByParentCount: skippedByParent,
      };
    }, [busStudents]);

  const completedStopsCount = useMemo(
    () => busStops.filter((s) => s.status === 'completed').length,
    [busStops],
  );
  const stopProgressPct =
    trip?.status === 'completed'
      ? 100
      : Math.round((completedStopsCount / Math.max(1, busStops.length)) * 100);

  const driverSafetyRecord = useMemo(
    () => safetyRecords.find((r) => r.busId === bus.id) ?? null,
    [safetyRecords, bus.id],
  );
  const safetyScore = driverSafetyRecord?.safetyScore ?? 100;
  const safetyScoreColor =
    safetyScore >= 85 ? '#16a34a' : safetyScore >= 70 ? '#d97706' : '#dc2626';

  const driverUid = auth.currentUser?.uid || session?.userId || driver.id;

  const handleLogout = useCallback(() => {
    void signOutUser();
    logout();
    navigate('/login');
  }, [logout, navigate]);

  const handleUpdateBoardingWithSync = useCallback(
    (studentId: string, status: BoardingStatus) => {
      setStudentBoardingStatus(studentId, status);
      if (!isFirebaseConfigured) return;
      const targetStu = busStudents.find((s) => s.id === studentId);
      const stuStopName =
        stops.find((st) => st.id === targetStu?.stopId)?.name ??
        nextStop?.name ??
        'Route Stop';
      const todayDate = new Date().toISOString().slice(0, 10);
      if (status === 'boarded' || status === 'dropped_off') {
        void recordQrAttendanceInFirestore({
          studentId,
          studentName: targetStu?.name ?? studentId,
          busId: bus.id,
          stopName: stuStopName,
          status,
          markedBy: driverUid,
          markedByName: driver.name,
          source: 'manual',
        }).catch(() => {});
        return;
      }
      void markStudentAttendanceInFirestore({
        studentId,
        studentName: targetStu?.name ?? studentId,
        busId: bus.id,
        stopName: stuStopName,
        date: todayDate,
        status,
        markedBy: driverUid,
        markedByName: driver.name,
        updatedBy: driver.name,
      }).catch(() => {});
    },
    [
      setStudentBoardingStatus,
      busStudents,
      stops,
      nextStop?.name,
      bus.id,
      driverUid,
      driver.name,
    ],
  );

  // Sync Firestore attendance/notifications & RTDB locations for active bus
  useEffect(() => {
    if (!isFirebaseConfigured || !bus?.id) return undefined;
    const todayDate = new Date().toISOString().slice(0, 10);
    const noopError = () => {};

    const unsubAtt = subscribeAttendanceFromFirestore(
      todayDate,
      mergeRemoteAttendance,
      bus.id,
      noopError,
    );
    const unsubNotifs = subscribeToNotifications(
      mergeRemoteGeofenceNotifications,
      bus.id,
      30,
      noopError,
    );
    const unsubRtdb = subscribeToBusLocation(
      bus.id,
      (loc) => {
        if (loc) applyRemoteBusLocation(loc);
      },
      noopError,
    );

    return () => {
      unsubAtt();
      unsubNotifs();
      unsubRtdb();
    };
  }, [
    bus?.id,
    applyRemoteBusLocation,
    mergeRemoteAttendance,
    mergeRemoteGeofenceNotifications,
  ]);

  useEffect(() => {
    if (
      !isFirebaseConfigured ||
      !bus?.id ||
      trip?.status !== 'in_progress' ||
      presence === 'offline'
    ) {
      return;
    }
    void publishBusLocationToRtdb(bus.id, {
      busCode: bus.code,
      lat: bus.coordinates.lat,
      lng: bus.coordinates.lng,
      speedKmh: bus.speedKmh,
      headingDeg: bus.headingDeg,
      driverStatus: presence,
      timestamp: bus.lastPingAt,
      updatedBy: driver.name,
    }).catch(() => {});
  }, [
    bus.id,
    bus.code,
    bus.coordinates.lat,
    bus.coordinates.lng,
    bus.speedKmh,
    bus.headingDeg,
    bus.lastPingAt,
    trip?.status,
    presence,
    driver.name,
  ]);

  useEffect(() => {
    latestHeadingRef.current = bus.headingDeg;
  }, [bus.headingDeg]);

  // Real browser geolocation watchPosition while trip is active & online
  const isGeolocationSupported =
    typeof navigator !== 'undefined' && 'geolocation' in navigator;

  useEffect(() => {
    if (
      !bus?.id ||
      trip?.status !== 'in_progress' ||
      presence === 'offline' ||
      !isGeolocationSupported
    ) {
      return undefined;
    }

    const busId = bus.id;
    const isSimulating = Boolean(trip?.isSimulating);

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        setGpsWatchError(null);
        setGpsWatchLive(true);

        // When laptop route simulation is toggled ON, let route simulator drive coords cleanly
        if (isSimulating) {
          return;
        }
        if (now - lastGeoPushRef.current < 3000) {
          return;
        }
        lastGeoPushRef.current = now;

        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const speedKmh =
          position.coords.speed != null && position.coords.speed >= 0
            ? Math.round(position.coords.speed * 3.6)
            : 24;
        const headingDeg =
          position.coords.heading != null &&
          Number.isFinite(position.coords.heading)
            ? Math.round(position.coords.heading)
            : latestHeadingRef.current;

        setLastLivePushAt(now);
        applyRemoteBusLocation({
          busId,
          lat,
          lng,
          speedKmh,
          headingDeg,
          driverStatus: 'active',
          timestamp: now,
        });
        void updateBusLocation(busId, lat, lng, speedKmh, headingDeg).catch(
          () => {},
        );
      },
      (geoErr) => {
        setGpsWatchLive(false);
        setGpsWatchError(
          geoErr.message || 'Location permission denied or unavailable.',
        );
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 10000,
      },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [
    bus?.id,
    trip?.status,
    trip?.isSimulating,
    presence,
    isGeolocationSupported,
    applyRemoteBusLocation,
  ]);

  const handleToggleTripActive = useCallback(
    (active: boolean) => {
      if (active) {
        setGpsWatchError(null);
        startTrip(bus.id);
      } else {
        setGpsWatchLive(false);
        setGpsWatchError(null);
        completeTrip(bus.id);
      }
    },
    [bus.id, startTrip, completeTrip],
  );

  const effectiveLiveState: 'live' | 'gps_error' | 'offline' =
    presence === 'offline' || trip?.status !== 'in_progress'
      ? 'offline'
      : !trip?.isSimulating &&
          (!isGeolocationSupported || Boolean(gpsWatchError))
        ? 'gps_error'
        : 'live';
  const effectiveLastUpdatedAt = lastLivePushAt ?? trip?.lastPingAt ?? bus.lastPingAt;

  const driverNavGroups = useMemo<SidebarNavGroup[]>(
    () => [
      {
        key: 'driver-console',
        heading: t('nav.group.driverConsole'),
        items: [
          {
            key: 'dashboard',
            label: t('nav.dashboard'),
            icon: <DashboardOutlined />,
            active: activeTab === 'dashboard',
            onClick: () => setActiveTab('dashboard'),
          },
          {
            key: 'trip',
            label: t('driver.tab.trip'),
            icon: <CarOutlined />,
            active: activeTab === 'trip',
            onClick: () => setActiveTab('trip'),
          },
          {
            key: 'stops',
            label: t('driver.tab.stops'),
            icon: <UnorderedListOutlined />,
            active: activeTab === 'stops',
            badgeCount: busStops.length,
            badgeColor: '#06B6D4',
            onClick: () => setActiveTab('stops'),
          },
          {
            key: 'qr-scanner',
            label: t('nav.qrScanner'),
            icon: <QrcodeOutlined />,
            onClick: () => setQrModalOpen(true),
          },
          {
            key: 'simulator',
            label: t('driver.tab.simulator'),
            icon: <RadarChartOutlined />,
            active: activeTab === 'simulator',
            badgeCount: queuedPings.length,
            badgeColor: '#d97706',
            onClick: () => setActiveTab('simulator'),
          },
        ],
      },
    ],
    [t, activeTab, busStops.length, queuedPings.length, setActiveTab],
  );

  const handleSubmitSos = () => {
    triggerDriverSos(bus.id, sosKind, sosNote);
    setSosModalOpen(false);
    setSosNote('');
    void message.error(
      `Priority alert dispatched to Admin Control Tower for ${bus.code}.`,
    );
  };

  const urlScanPrompt = useMemo(() => {
    if (!urlScanStudentId) return null;
    const cleanToken = urlScanStudentId.toLowerCase().replace(/^qr-/, '');
    const matchedStudent =
      students.find((s) => s.id.toLowerCase() === cleanToken) ?? null;
    const matchedLog = !matchedStudent
      ? attendanceLogs.find((l) => l.studentId.toLowerCase() === cleanToken) ??
        null
      : null;
    const fallbackSeedName =
      cleanToken === 'stu-101'
        ? 'Kavin Raj'
        : cleanToken === 'stu-102'
          ? 'Meera Krishnan'
          : undefined;
    const targetBusId = urlScanBusId || matchedStudent?.busId || bus.id;
    const matchedBus =
      buses.find(
        (b) =>
          b.id.toLowerCase() === targetBusId.toLowerCase() ||
          b.code.toLowerCase() === targetBusId.toLowerCase(),
      ) ?? null;
    const targetStops = stops
      .filter((st) => st.busId === (matchedBus?.id ?? bus.id))
      .sort((a, b) => a.sequence - b.sequence);
    const assignedStop = targetStops.find(
      (st) => st.id === matchedStudent?.stopId,
    );
    const defaultStopName =
      assignedStop?.name ??
      targetStops.find((st) => st.status === 'next')?.name ??
      matchedLog?.stopName ??
      targetStops[0]?.name ??
      'Route Stop';

    return {
      studentId: matchedStudent?.id ?? matchedLog?.studentId ?? urlScanStudentId,
      studentName:
        matchedStudent?.name ??
        matchedLog?.studentName ??
        fallbackSeedName ??
        urlScanStudentId,
      busId: matchedBus?.id ?? targetBusId,
      busCode: matchedBus?.code ?? targetBusId,
      matchedBusIdInStore: matchedBus?.id ?? null,
      defaultStopName,
      stopOptions: targetStops.map((st) => ({
        value: st.name,
        label: `#${st.sequence} ${st.name}`,
      })),
      isParentSkipped: Boolean(matchedStudent?.leaveRequest?.isAbsentToday),
      skipDate: matchedStudent?.leaveRequest?.date,
    };
  }, [
    urlScanStudentId,
    urlScanBusId,
    students,
    attendanceLogs,
    buses,
    bus,
    stops,
  ]);

  const handleDismissUrlScan = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('scanStudentId');
    next.delete('busId');
    setUrlStopOverride(null);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleConfirmUrlAttendance = useCallback(
    async (status: 'boarded' | 'dropped_off') => {
      if (!urlScanPrompt) return;
      if (urlScanPrompt.isParentSkipped) {
        void message.error(
          `${urlScanPrompt.studentName} was marked Skipped by Parent (${urlScanPrompt.skipDate ?? 'today'}).`,
        );
        return;
      }

      const stopName = urlStopOverride || urlScanPrompt.defaultStopName;
      const now = Date.now();
      setUrlScanSubmitting(true);

      recordStudentAttendanceLog({
        id: `att-${now}-${urlScanPrompt.studentId}`,
        studentId: urlScanPrompt.studentId,
        studentName: urlScanPrompt.studentName,
        busId: urlScanBusId || urlScanPrompt.busId,
        stopName,
        status,
        markedBy: driverUid,
        markedByName: driver.name,
        timestamp: now,
        date: new Date(now).toISOString().slice(0, 10),
        source: 'qr_scan',
      });

      if (isFirebaseConfigured) {
        try {
          const saved = await recordQrAttendanceInFirestore({
            studentId: urlScanPrompt.studentId,
            studentName: urlScanPrompt.studentName,
            busId: urlScanBusId || urlScanPrompt.busId,
            stopName,
            status,
            markedBy: driverUid,
            markedByName: driver.name,
            source: 'qr_scan',
          });
          recordStudentAttendanceLog(saved);
        } catch {
          // Local store remains updated even if Firestore permission is restricted in demo mode
        }
      }

      if (
        urlScanPrompt.matchedBusIdInStore &&
        urlScanPrompt.matchedBusIdInStore !== bus.id
      ) {
        setSelectedDriverBus(urlScanPrompt.matchedBusIdInStore);
      }

      setUrlScanSubmitting(false);
      handleDismissUrlScan();

      const statusLabel =
        status === 'boarded' ? t('status.boarded') : t('status.droppedOff');
      void message.success(
        `${urlScanPrompt.studentName} (${urlScanPrompt.studentId}) marked ${statusLabel} at ${stopName}.`,
      );
    },
    [
      urlScanPrompt,
      urlStopOverride,
      urlScanBusId,
      recordStudentAttendanceLog,
      driverUid,
      driver.name,
      bus.id,
      setSelectedDriverBus,
      handleDismissUrlScan,
      message,
      t,
    ],
  );

  return (
    <RightSidebarLayout
      roleLabel="DRIVER"
      roleColor="#06B6D4"
      userName={driver.name}
      userSubtitle={`${bus.code} · ${driver.licenceId}`}
      onLogout={handleLogout}
      navGroups={driverNavGroups}
      bodyClassName="driver-shell"
      headerLeftExtra={
        <Space size={6} className="header-compact-meta">
          <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
            {bus.code}
          </Tag>
          <Text type="secondary" style={{ fontSize: 12 }} className="header-hide-sm">
            {school.shortName}
          </Text>
        </Space>
      }
      headerCenter={<DriverPresenceBadge status={presence} longLabel />}
      headerRightExtra={
        <Space size={6}>
          <Button
            size="small"
            icon={<QrcodeOutlined />}
            onClick={() => setQrModalOpen(true)}
            className="header-hide-sm"
          >
            {t('nav.qrScanner')}
          </Button>
          <EtaBadge
            delayMinutes={bus.delayMinutes}
            lastPingAt={bus.lastPingAt}
            compact
          />
        </Space>
      }
    >
      <div className="driver-pwa-frame">
        <div className="driver-pwa-topbar">
          <Flex align="center" justify="space-between" gap={8}>
            <Space size={8}>
              <Text strong style={{ color: '#fff', fontSize: 13 }}>
                {t('driver.title')}
              </Text>
              <DriverPresenceBadge status={presence} compact />
            </Space>
            <Button
              size="small"
              icon={<QrcodeOutlined />}
              onClick={() => setQrModalOpen(true)}
            >
              QR
            </Button>
          </Flex>

          <Flex
            align="center"
            justify="space-between"
            gap={10}
            style={{ marginTop: 10 }}
          >
            <Select
              size="middle"
              value={bus.id}
              onChange={(id) => {
                setSelectedDriverBus(id);
                setRecenterTrigger((n) => n + 1);
              }}
              style={{ flex: 1 }}
              options={buses.map((b) => ({
                value: b.id,
                label: `${b.code} · ${b.driverName}`,
              }))}
            />
            <EtaBadge
              delayMinutes={bus.delayMinutes}
              lastPingAt={bus.lastPingAt}
              compact
            />
          </Flex>

          <div className="driver-presence-bar" style={{ marginTop: 8 }}>
            <Segmented<'active' | 'online' | 'offline'>
              size="small"
              block
              value={
                presence === 'offline'
                  ? 'offline'
                  : presence === 'online'
                    ? 'online'
                    : 'active'
              }
              onChange={handlePresenceSelect}
              options={[
                { label: 'Active (Sharing Live)', value: 'active' },
                { label: 'Online (Idle)', value: 'online' },
                { label: 'Offline', value: 'offline' },
              ]}
            />
          </div>
        </div>

        <div className="driver-pwa-body">
          {presence === 'offline' && (
            <AntAlert
              type="warning"
              showIcon
              icon={<WifiOutlined />}
              title={`You are offline — ${queuedPings.length} GPS pings queued locally.`}
              description={
                trip?.status === 'in_progress'
                  ? '10s simulator pings are stored locally without moving the live map marker.'
                  : 'Connection paused. Reconnect & Sync when ready to resume live sharing.'
              }
              action={
                <Button
                  size="small"
                  type="primary"
                  onClick={handleReconnectAndSync}
                >
                  Reconnect & Sync
                </Button>
              }
            />
          )}

          {jumpNotice && (
            <AntAlert
              type="error"
              showIcon
              closable={{ onClose: () => dismissJumpNotice(bus.id) }}
              title={`Impossible GPS Jump Rejected (+${jumpNotice.distanceKm} km)`}
              description={`Rejected (${jumpNotice.rejectedCoords.lat.toFixed(
                3,
              )}, ${jumpNotice.rejectedCoords.lng.toFixed(
                3,
              )}) at ${jumpNotice.impliedSpeedKmh.toLocaleString()} km/h. Kept valid position (${jumpNotice.keptCoords.lat.toFixed(
                4,
              )}, ${jumpNotice.keptCoords.lng.toFixed(4)}).`}
            />
          )}

          {activeTab === 'dashboard' && (
            <>
              {/* Top Driver Status Card */}
              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                styles={{ body: { padding: 14 } }}
              >
                <Flex justify="space-between" align="center" gap={10}>
                  <Space size={10} align="center">
                    <div className="driver-avatar-circle">
                      <UserOutlined />
                    </div>
                    <div>
                      <Space size={6} wrap>
                        <Text strong style={{ fontSize: 14 }}>
                          {driver.name}
                        </Text>
                        <DriverPresenceBadge status={presence} compact />
                      </Space>
                      <div>
                        <Text strong style={{ fontSize: 12, color: '#2563eb' }}>
                          {bus.code} ({bus.plateNumber})
                        </Text>
                      </div>
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        Afternoon Drop · 03:10 PM – 04:15 PM
                      </Text>
                      <div style={{ marginTop: 4 }}>
                        <Tag color="purple" variant="filled" style={{ fontSize: 10 }}>
                          {t('demo.simulatedData')}
                        </Tag>
                      </div>
                    </div>
                  </Space>

                  <div style={{ textAlign: 'center', flexShrink: 0 }}>
                    <Progress
                      type="dashboard"
                      percent={safetyScore}
                      size={60}
                      strokeColor={safetyScoreColor}
                      format={renderDriverScore}
                    />
                    <div>
                      <Text type="secondary" style={{ fontSize: 10 }}>
                        <SafetyCertificateOutlined /> Safety
                      </Text>
                    </div>
                  </div>
                </Flex>
              </Card>

              {/* Big Primary Action Card */}
              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                styles={{ body: { padding: 14 } }}
              >
                <Flex
                  justify="space-between"
                  align="center"
                  wrap="wrap"
                  gap={8}
                  style={{ marginBottom: 10 }}
                >
                  <div>
                    <Title level={5} style={{ margin: 0 }}>
                      {t('driver.tripControls')}
                    </Title>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {t('driver.lastUpdated')}:{' '}
                      <RelativeTime timestamp={effectiveLastUpdatedAt} />
                    </Text>
                  </div>
                  <Space size={6} align="center">
                    <Tag
                      color={
                        effectiveLiveState === 'live'
                          ? 'success'
                          : effectiveLiveState === 'gps_error'
                            ? 'error'
                            : 'default'
                      }
                      variant="filled"
                      style={{ marginInlineEnd: 0 }}
                    >
                      {effectiveLiveState === 'live'
                        ? t('driver.liveGpsActive')
                        : effectiveLiveState === 'gps_error'
                          ? t('driver.gpsError')
                          : t('presence.offline')}
                    </Tag>
                    <Switch
                      checked={trip?.status === 'in_progress'}
                      checkedChildren="ON"
                      unCheckedChildren="OFF"
                      onChange={handleToggleTripActive}
                      aria-label={`${t('driver.startTrip')} / ${t('driver.stopTrip')}`}
                    />
                  </Space>
                </Flex>

                {effectiveLiveState === 'gps_error' && (
                  <AntAlert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 10, borderRadius: 10 }}
                    title={
                      !isGeolocationSupported
                        ? 'Geolocation not supported in this browser.'
                        : gpsWatchError || 'Waiting for GPS signal'
                    }
                    description="Enable 'Simulate Movement' below to test live RTDB tracking on a laptop."
                  />
                )}

                {trip?.status === 'not_started' && (
                  <Button
                    type="primary"
                    size="large"
                    block
                    icon={<PlayCircleOutlined />}
                    style={{ height: 50, fontWeight: 700, borderRadius: 12 }}
                    onClick={() => handleToggleTripActive(true)}
                  >
                    {t('driver.startTrip')}
                  </Button>
                )}

                {trip?.status === 'in_progress' && (
                  <Button
                    danger
                    type="primary"
                    size="large"
                    block
                    icon={<StopOutlined />}
                    style={{ height: 48, fontWeight: 700, borderRadius: 12 }}
                    onClick={() => handleToggleTripActive(false)}
                  >
                    {t('driver.stopTrip')} ({gpsWatchLive ? 'GPS' : 'Trip'})
                  </Button>
                )}

                {trip?.status === 'completed' && (
                  <Button
                    type="primary"
                    ghost
                    size="large"
                    block
                    icon={<ReloadOutlined />}
                    onClick={() => resetTrip(bus.id)}
                  >
                    {t('driver.resetRun')}
                  </Button>
                )}

                <Flex
                  justify="space-between"
                  align="center"
                  style={{
                    marginTop: 12,
                    paddingTop: 10,
                    borderTop: '1px solid rgba(148,163,184,0.2)',
                  }}
                >
                  <Space size={6}>
                    <ClockCircleOutlined style={{ color: '#06B6D4' }} />
                    <Text strong style={{ fontSize: 12 }}>
                      {t('driver.simulateMovement')}
                    </Text>
                  </Space>
                  <Switch
                    checked={Boolean(trip?.isSimulating)}
                    disabled={trip?.status === 'completed'}
                    onChange={(checked) => toggleSimulation(bus.id, checked)}
                  />
                </Flex>

                {(presence === 'offline' || queuedPings.length > 0) && (
                  <Flex
                    justify="space-between"
                    align="center"
                    style={{
                      marginTop: 10,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: 'rgba(245, 158, 11, 0.14)',
                    }}
                  >
                    <Text style={{ fontSize: 12 }} strong>
                      Offline Queue: {queuedPings.length} pings buffered
                    </Text>
                    <Button
                      size="small"
                      type="primary"
                      icon={<CloudSyncOutlined />}
                      onClick={handleReconnectAndSync}
                    >
                      Sync Now
                    </Button>
                  </Flex>
                )}
              </Card>

              {/* Today's Trip KPIs (3 compact tiles) */}
              <Row gutter={[8, 8]}>
                <Col span={8}>
                  <Card
                    size="small"
                    variant="borderless"
                    className="driver-action-card"
                    styles={{ body: { padding: 10, textAlign: 'center' } }}
                  >
                    <Text type="secondary" style={{ fontSize: 10, display: 'block' }}>
                      Assigned / Board / Skip
                    </Text>
                    <Text strong style={{ fontSize: 15 }}>
                      {busStudents.length} / {boardedCount} /{' '}
                      <span style={{ color: '#d97706' }}>{skippedByParentCount}</span>
                    </Text>
                  </Card>
                </Col>
                <Col span={8}>
                  <Card
                    size="small"
                    variant="borderless"
                    className="driver-action-card"
                    styles={{ body: { padding: 10, textAlign: 'center' } }}
                  >
                    <Text type="secondary" style={{ fontSize: 10, display: 'block' }}>
                      Next Stop
                    </Text>
                    <Text strong ellipsis style={{ fontSize: 12, display: 'block' }}>
                      {nextStop ? nextStop.name : 'All Reached'}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 10 }}>
                      {nextStop?.scheduledTime ?? '—'}
                    </Text>
                  </Card>
                </Col>
                <Col span={8}>
                  <Card
                    size="small"
                    variant="borderless"
                    className="driver-action-card"
                    styles={{ body: { padding: 10 } }}
                  >
                    <Flex justify="space-between" align="center">
                      <Text type="secondary" style={{ fontSize: 10 }}>
                        Stops
                      </Text>
                      <Text strong style={{ fontSize: 11 }}>
                        {completedStopsCount}/{busStops.length}
                      </Text>
                    </Flex>
                    <Progress
                      percent={stopProgressPct}
                      size="small"
                      showInfo={false}
                      strokeColor="#06B6D4"
                      style={{ marginTop: 6 }}
                    />
                  </Card>
                </Col>
              </Row>

              {/* Quick Action Grid */}
              <Row gutter={[8, 8]}>
                <Col span={12}>
                  <Button
                    size="large"
                    block
                    type="primary"
                    ghost
                    icon={<RadarChartOutlined />}
                    className="driver-quick-btn"
                    onClick={() => setActiveTab('simulator')}
                  >
                    {t('driver.openMapSimulator')}
                  </Button>
                </Col>
                <Col span={12}>
                  <Button
                    size="large"
                    block
                    icon={<QrcodeOutlined />}
                    className="driver-quick-btn"
                    onClick={() => setQrModalOpen(true)}
                  >
                    {t('nav.qrScanner')}
                  </Button>
                </Col>
                <Col span={12}>
                  <Button
                    size="large"
                    block
                    icon={<UnorderedListOutlined />}
                    className="driver-quick-btn"
                    onClick={() => setActiveTab('stops')}
                  >
                    {t('driver.stopChecklist')}
                  </Button>
                </Col>
                <Col span={12}>
                  <Button
                    size="large"
                    block
                    danger
                    type="primary"
                    icon={<AlertOutlined />}
                    className="driver-quick-btn"
                    onClick={() => setSosModalOpen(true)}
                  >
                    {t('driver.reportSos')}
                  </Button>
                </Col>
              </Row>
            </>
          )}

          {activeTab === 'trip' && (
            <>
              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                styles={{ body: { padding: 12 } }}
              >
                <Flex justify="space-between" align="flex-start" gap={8}>
                  <Space size={10} align="center">
                    <div className="driver-avatar-circle">
                      <UserOutlined />
                    </div>
                    <div>
                      <Text strong style={{ fontSize: 13 }}>
                        {driver.name}
                      </Text>
                      <div>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          <IdcardOutlined /> {driver.licenceId}
                        </Text>
                      </div>
                      <div>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          <PhoneOutlined /> {driver.phone}
                        </Text>
                      </div>
                    </div>
                  </Space>
                  <div style={{ textAlign: 'right' }}>
                    <Tag
                      color={
                        driver.licenceStatus === 'valid'
                          ? 'success'
                          : driver.licenceStatus === 'expiring_soon'
                            ? 'warning'
                            : 'error'
                      }
                      variant="filled"
                      style={{ marginInlineEnd: 0, fontSize: 10 }}
                    >
                      {driver.licenceStatus.replace('_', ' ').toUpperCase()}
                    </Tag>
                    <div style={{ marginTop: 6 }}>
                      <Space size={4}>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          Shift
                        </Text>
                        <Switch
                          size="small"
                          checked={driver.available}
                          onChange={() => toggleDriverAvailability(driver.id)}
                        />
                      </Space>
                    </div>
                  </div>
                </Flex>
              </Card>

              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                styles={{ body: { padding: 12 } }}
              >
                <Flex justify="space-between" align="center" gap={8}>
                  <div>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {t('driver.assignedBusRoute')}
                    </Text>
                    <div>
                      <Text strong style={{ fontSize: 14 }}>
                        {bus.code} ({bus.plateNumber})
                      </Text>
                    </div>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {bus.routeName} · {busStops.length} stops
                    </Text>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
                      {assignedSeats}/{bus.capacity}
                    </Tag>
                    <div style={{ marginTop: 4 }}>
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        {school.shortName}
                      </Text>
                    </div>
                  </div>
                </Flex>
              </Card>

              <Card
                size="small"
                variant="outlined"
                style={{ borderRadius: 14, overflow: 'hidden' }}
                styles={{ body: { padding: 0 } }}
              >
                <MapCanvas
                  buses={singleBusList}
                  stops={busStops}
                  selectedBusId={bus.id}
                  highlightedStopId={nextStop?.id ?? null}
                  compareMode={
                    bus.activeRouteMode === 'optimised' ? 'optimised' : 'naive'
                  }
                  fitBusId={bus.id}
                  recenterTrigger={recenterTrigger}
                  followSelectedBus={trip?.isSimulating}
                  schoolLocation={school.coordinates}
                  schoolLabel={school.shortName}
                  height={190}
                  fitPadding={34}
                  toolbarVariant="driver"
                />
                <div className="driver-telemetry-strip">
                  <span>
                    <CompassOutlined /> {bus.speedKmh} km/h · {bus.headingDeg}°
                  </span>
                  <span>
                    <EnvironmentOutlined /> {bus.coordinates.lat.toFixed(4)},{' '}
                    {bus.coordinates.lng.toFixed(4)}
                  </span>
                  <span>Pings: {trip?.pingCount ?? 0}</span>
                </div>
                {(nextStop ?? busStops[0]) && (
                  <div style={{ padding: '8px 10px', borderTop: '1px solid rgba(148,163,184,0.2)' }}>
                    <Button
                      block
                      size="small"
                      type="primary"
                      icon={<SendOutlined />}
                      href={`https://www.google.com/maps/dir/?api=1&origin=${bus.coordinates.lat},${bus.coordinates.lng}&destination=${(nextStop ?? busStops[0]).coordinates.lat},${(nextStop ?? busStops[0]).coordinates.lng}&travelmode=driving`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ background: '#059669', borderColor: '#059669' }}
                    >
                      Navigate Next Stop in Google Maps ({(nextStop ?? busStops[0]).name})
                    </Button>
                  </div>
                )}
              </Card>

              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                styles={{ body: { padding: 14 } }}
              >
                <Flex
                  justify="space-between"
                  align="center"
                  style={{ marginBottom: 10 }}
                >
                  <div>
                    <Title level={5} style={{ margin: 0 }}>
                      {t('driver.tripControls')}
                    </Title>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {t('driver.lastUpdated')}:{' '}
                      <RelativeTime timestamp={effectiveLastUpdatedAt} />
                    </Text>
                  </div>
                  <Space size={6}>
                    <Tag
                      color={
                        effectiveLiveState === 'live'
                          ? 'success'
                          : effectiveLiveState === 'gps_error'
                            ? 'error'
                            : 'default'
                      }
                      variant="filled"
                      style={{ marginInlineEnd: 0 }}
                    >
                      {effectiveLiveState === 'live'
                        ? t('driver.liveGpsActive')
                        : effectiveLiveState === 'gps_error'
                          ? t('driver.gpsError')
                          : t('presence.offline')}
                    </Tag>
                    <Switch
                      checked={trip?.status === 'in_progress'}
                      checkedChildren="ON"
                      unCheckedChildren="OFF"
                      onChange={handleToggleTripActive}
                    />
                  </Space>
                </Flex>

                {trip?.status === 'not_started' && (
                  <Button
                    type="primary"
                    size="large"
                    block
                    icon={<PlayCircleOutlined />}
                    style={{ height: 50, fontWeight: 700, borderRadius: 12 }}
                    onClick={() => handleToggleTripActive(true)}
                  >
                    {t('driver.startTrip')}
                  </Button>
                )}

                {trip?.status === 'in_progress' && (
                  <Space
                    orientation="vertical"
                    size={10}
                    style={{ width: '100%' }}
                  >
                    <Flex gap={8}>
                      <Button
                        type="primary"
                        size="large"
                        block
                        icon={<ThunderboltOutlined />}
                        style={{ height: 48, fontWeight: 600 }}
                        onClick={() => throttledSendPing(bus.id)}
                      >
                        {t('driver.stepForward')}
                      </Button>
                      <Button
                        danger
                        size="large"
                        icon={<StopOutlined />}
                        style={{ height: 48, fontWeight: 600 }}
                        onClick={() => handleToggleTripActive(false)}
                      >
                        {t('driver.stopTrip')}
                      </Button>
                    </Flex>

                    <Flex
                      justify="space-between"
                      align="center"
                      style={{ padding: '4px 2px' }}
                    >
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {t('driver.simulateMovement')}
                      </Text>
                      <Switch
                        size="small"
                        checked={Boolean(trip?.isSimulating)}
                        onChange={(checked) => toggleSimulation(bus.id, checked)}
                      />
                    </Flex>

                    <Button
                      block
                      size="large"
                      icon={<CheckCircleOutlined />}
                      onClick={() => throttledAdvanceStop(bus.id)}
                    >
                      {nextStop
                        ? `#${nextStop.sequence}: ${nextStop.name}`
                        : 'Finish Final Stop'}
                    </Button>
                  </Space>
                )}

                {trip?.status === 'completed' && (
                  <Flex align="center" justify="space-between" gap={8}>
                    <Text type="success" strong style={{ fontSize: 13 }}>
                      {t('status.completed')}
                    </Text>
                    <Button
                      type="primary"
                      ghost
                      icon={<ReloadOutlined />}
                      onClick={() => resetTrip(bus.id)}
                    >
                      {t('driver.resetRun')}
                    </Button>
                  </Flex>
                )}
              </Card>
            </>
          )}

          {activeTab === 'stops' && (
            <>
              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                title={
                  <Space size={6}>
                    <QrcodeOutlined style={{ color: '#06B6D4' }} />
                    <span>{t('qr.scanTitle')}</span>
                  </Space>
                }
                extra={
                  <Button
                    size="small"
                    type="link"
                    onClick={() => setQrModalOpen(true)}
                    style={{ padding: 0 }}
                  >
                    Full Modal
                  </Button>
                }
                styles={{ body: { padding: 12 } }}
              >
                <StudentQrScannerPanel
                  bus={bus}
                  stops={busStops}
                  allStudents={students}
                  busStudents={busStudents}
                  driverUid={driverUid}
                  driverName={driver.name}
                  nextStop={nextStop}
                  active={activeTab === 'stops' && !qrModalOpen}
                  compact
                />
              </Card>

              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                title={`${t('driver.checklistTitle')} (${busStops.length})`}
                extra={
                  <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
                    {boardedCount} · {droppedCount} · {absentCount}
                  </Tag>
                }
                styles={{ body: { padding: 12 } }}
              >
              <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                {busStops.map((stop) => {
                  const stopStudents = busStudents.filter(
                    (s) => s.stopId === stop.id,
                  );
                  const stopSkippedCount = stopStudents.filter(
                    (s) => s.leaveRequest?.isAbsentToday,
                  ).length;
                  const allStopSkipped =
                    stopStudents.length > 0 &&
                    stopSkippedCount === stopStudents.length;
                  return (
                    <div
                      key={stop.id}
                      className={`driver-stop-card status-${stop.status}`}
                    >
                      <Flex
                        justify="space-between"
                        align="flex-start"
                        gap={8}
                      >
                        <div>
                          <Space size={6} wrap>
                            <Tag
                              color={
                                stop.status === 'completed'
                                  ? 'success'
                                  : stop.status === 'next'
                                    ? 'processing'
                                    : 'default'
                              }
                              variant="filled"
                              style={{ marginInlineEnd: 0 }}
                            >
                              #{stop.sequence}
                            </Tag>
                            <Text strong style={{ fontSize: 13 }}>
                              {stop.name}
                            </Text>
                            {allStopSkipped && (
                              <Tag color="warning" variant="filled">
                                All Skipped · Do Not Wait
                              </Tag>
                            )}
                          </Space>
                          <div>
                            <Text type="secondary" style={{ fontSize: 11 }}>
                              {stop.scheduledTime} → {stop.estimatedTime}
                            </Text>
                          </div>
                        </div>

                        <Tag
                          color={
                            stop.status === 'completed'
                              ? 'success'
                              : stop.status === 'next'
                                ? 'blue'
                                : 'default'
                          }
                          variant="filled"
                          style={{ marginInlineEnd: 0 }}
                        >
                          {stop.status === 'completed'
                            ? t('parent.reached')
                            : stop.status === 'next'
                              ? `ETA ${stop.etaMinutes}m`
                              : 'Upcoming'}
                        </Tag>
                      </Flex>

                      {stopStudents.length > 0 && (
                        <Space
                          orientation="vertical"
                          size={8}
                          style={{ width: '100%', marginTop: 8 }}
                        >
                          {stopStudents.map((stu) => {
                            const isParentSkipped = Boolean(
                              stu.leaveRequest?.isAbsentToday,
                            );
                            return (
                              <div
                                key={stu.id}
                                className={`manifest-row${isParentSkipped ? ' is-parent-skipped' : ''}`}
                              >
                                <Flex
                                  justify="space-between"
                                  align="center"
                                  wrap="wrap"
                                  gap={4}
                                  style={{ marginBottom: 6 }}
                                >
                                  <Space size={6} wrap>
                                    <Text strong style={{ fontSize: 12 }}>
                                      {stu.name}{' '}
                                      <Text
                                        type="secondary"
                                        style={{ fontSize: 11 }}
                                      >
                                        ({stu.grade}
                                        {stu.seatNumber
                                          ? ` · Seat #${stu.seatNumber}`
                                          : ''}
                                        )
                                      </Text>
                                    </Text>
                                    {isParentSkipped && (
                                      <Tag
                                        color="warning"
                                        variant="filled"
                                        style={{
                                          marginInlineEnd: 0,
                                          fontSize: 10,
                                        }}
                                      >
                                        {t('leave.skippedByParent')}
                                      </Tag>
                                    )}
                                  </Space>
                                  <Tag
                                    color={
                                      isParentSkipped
                                        ? 'warning'
                                        : stu.boardingStatus === 'boarded'
                                          ? 'processing'
                                          : stu.boardingStatus === 'dropped_off'
                                            ? 'success'
                                            : stu.boardingStatus === 'absent'
                                              ? 'error'
                                              : 'default'
                                    }
                                    variant="filled"
                                    style={{ marginInlineEnd: 0, fontSize: 10 }}
                                  >
                                    {isParentSkipped
                                      ? t('leave.skippedByParent')
                                      : stu.boardingStatus === 'boarded'
                                        ? t('status.boarded')
                                        : stu.boardingStatus === 'dropped_off'
                                          ? t('status.droppedOff')
                                          : stu.boardingStatus === 'absent'
                                            ? t('status.absent')
                                            : t('status.waiting')}
                                  </Tag>
                                </Flex>
                                {isParentSkipped && (
                                  <div style={{ marginBottom: 6 }}>
                                    <Text
                                      type="secondary"
                                      style={{ fontSize: 11 }}
                                    >
                                      Parent leave ({stu.leaveRequest?.date}):{' '}
                                      {stu.leaveRequest?.reason ||
                                        'Do not wait at this stop'}
                                    </Text>
                                  </div>
                                )}
                                <Segmented<BoardingStatus>
                                  block
                                  size="small"
                                  disabled={isParentSkipped}
                                  value={stu.boardingStatus}
                                  onChange={(val) =>
                                    handleUpdateBoardingWithSync(stu.id, val)
                                  }
                                  options={[
                                    {
                                      label: t('status.boarded'),
                                      value: 'boarded',
                                    },
                                    {
                                      label: t('status.absent'),
                                      value: 'absent',
                                    },
                                    {
                                      label: t('status.droppedOff'),
                                      value: 'dropped_off',
                                    },
                                  ]}
                                />
                              </div>
                            );
                          })}
                        </Space>
                      )}
                    </div>
                  );
                })}
              </Space>
            </Card>
            </>
          )}

          {activeTab === 'simulator' && (
            <>
              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                styles={{ body: { padding: 14 } }}
              >
                <Flex
                  justify="space-between"
                  align="center"
                  style={{ marginBottom: 8 }}
                >
                  <Space size={6}>
                    <ClockCircleOutlined style={{ color: '#06B6D4' }} />
                    <Text strong style={{ fontSize: 13 }}>
                      {t('driver.simulateMovement')}
                    </Text>
                  </Space>
                  <Switch
                    checked={Boolean(trip?.isSimulating)}
                    disabled={trip?.status === 'completed'}
                    onChange={(checked) => toggleSimulation(bus.id, checked)}
                  />
                </Flex>

                <SimulatorCountdown
                  isSimulating={Boolean(trip?.isSimulating)}
                  intervalSec={trip?.gpsIntervalSec ?? 10}
                  lastPingAt={trip?.lastPingAt ?? bus.lastPingAt}
                />

                <Space
                  orientation="vertical"
                  size={8}
                  style={{ width: '100%' }}
                >
                  <Button
                    type="primary"
                    size="large"
                    block
                    icon={<SendOutlined />}
                    disabled={trip?.status === 'completed'}
                    onClick={() => throttledSendPing(bus.id)}
                  >
                    {t('driver.stepForward')}
                  </Button>

                  {bus.delayMinutes <= 5 ? (
                    <Button
                      size="large"
                      danger
                      block
                      icon={<WarningOutlined />}
                      onClick={() => injectDelay(bus.id, 7)}
                    >
                      {t('driver.simDelay')}
                    </Button>
                  ) : (
                    <Button
                      size="large"
                      block
                      onClick={() => clearDelay(bus.id)}
                    >
                      {t('driver.clearDelay')} (+{bus.delayMinutes}m)
                    </Button>
                  )}

                  <Button
                    size="large"
                    block
                    icon={<DisconnectOutlined />}
                    onClick={() => simulateStaleGps(bus.id)}
                  >
                    {t('driver.simStale')}
                  </Button>

                  {presence !== 'offline' ? (
                    <Button
                      size="large"
                      block
                      icon={<WifiOutlined />}
                      onClick={() => simulateGoOffline(bus.id)}
                    >
                      Simulate Go Offline
                    </Button>
                  ) : (
                    <Button
                      size="large"
                      type="primary"
                      block
                      icon={<CloudSyncOutlined />}
                      onClick={handleReconnectAndSync}
                      style={{
                        background: '#16a34a',
                        borderColor: '#16a34a',
                      }}
                    >
                      Reconnect & Sync ({queuedPings.length} queued)
                    </Button>
                  )}

                  <Button
                    size="large"
                    danger
                    type="dashed"
                    block
                    icon={<RadarChartOutlined />}
                    onClick={() => throttledSimJump(bus.id)}
                  >
                    {t('driver.simJump')}
                  </Button>

                  <Button
                    block
                    icon={<ReloadOutlined />}
                    onClick={() => resetTrip(bus.id)}
                  >
                    {t('driver.resetRun')}
                  </Button>
                </Space>
              </Card>

              <Card
                size="small"
                variant="borderless"
                className="driver-action-card"
                title="GPS Telemetry Packet Feed"
                styles={{ body: { padding: 12 } }}
              >
                <Space
                  orientation="vertical"
                  size={6}
                  style={{ width: '100%' }}
                >
                  {queuedPings.map((p) => (
                    <div
                      key={p.id}
                      className="ping-feed-row"
                      style={{ borderColor: '#fbbf24' }}
                    >
                      <Flex justify="space-between" align="center">
                        <Tag
                          color="warning"
                          variant="filled"
                          style={{ fontSize: 10, marginInlineEnd: 0 }}
                        >
                          QUEUED OFFLINE
                        </Tag>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          <RelativeTime timestamp={p.timestamp} />
                        </Text>
                      </Flex>
                      <div style={{ marginTop: 4 }}>
                        <Text style={{ fontSize: 11 }}>
                          {p.lat.toFixed(4)}, {p.lng.toFixed(4)} ·{' '}
                          {p.speedKmh.toLocaleString()} km/h
                        </Text>
                      </div>
                    </div>
                  ))}
                  {busPings.map((p) => (
                    <div
                      key={p.id}
                      className="ping-feed-row"
                      style={{
                        borderColor: p.accepted ? undefined : '#fecaca',
                      }}
                    >
                      <Flex justify="space-between" align="center">
                        <Space size={4}>
                          <Tag
                            color={p.accepted ? 'success' : 'error'}
                            variant="filled"
                            style={{ fontSize: 10, marginInlineEnd: 0 }}
                          >
                            {p.accepted ? 'ACCEPTED' : 'JUMP REJECTED'}
                          </Tag>
                          {p.source === 'offline_queue' && (
                            <Tag
                              color="blue"
                              variant="filled"
                              style={{ fontSize: 10, marginInlineEnd: 0 }}
                            >
                              SYNCED
                            </Tag>
                          )}
                        </Space>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          <RelativeTime timestamp={p.timestamp} />
                        </Text>
                      </Flex>
                      <div style={{ marginTop: 4 }}>
                        <Text style={{ fontSize: 11 }}>
                          {p.lat.toFixed(4)}, {p.lng.toFixed(4)} ·{' '}
                          {p.speedKmh.toLocaleString()} km/h
                        </Text>
                      </div>
                      {p.rejectionReason && (
                        <Text type="danger" style={{ fontSize: 11 }}>
                          {p.rejectionReason}
                        </Text>
                      )}
                    </div>
                  ))}
                </Space>
              </Card>
            </>
          )}
        </div>

        <div
          className="driver-bottom-nav"
          role="tablist"
          aria-label="Driver mobile tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'dashboard'}
            className={`driver-nav-btn${activeTab === 'dashboard' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('dashboard')}
          >
            <DashboardOutlined />
            <span>{t('nav.dashboard')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'trip'}
            className={`driver-nav-btn${activeTab === 'trip' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('trip')}
          >
            <CarOutlined />
            <span>{t('driver.tab.trip')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stops'}
            className={`driver-nav-btn${activeTab === 'stops' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('stops')}
          >
            <UnorderedListOutlined />
            <span>{t('driver.tab.stops')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'simulator'}
            className={`driver-nav-btn${activeTab === 'simulator' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('simulator')}
          >
            <RadarChartOutlined />
            <span>{t('driver.tab.simulator')}</span>
          </button>
        </div>
      </div>

      <Modal
        title={
          <Space size={8}>
            <AlertOutlined style={{ color: '#dc2626' }} />
            <span>{t('driver.reportSos')}</span>
          </Space>
        }
        open={sosModalOpen}
        onCancel={() => setSosModalOpen(false)}
        onOk={handleSubmitSos}
        okText="Send Alert to Control Tower"
        okButtonProps={{ danger: true }}
        width={420}
      >
        <Space orientation="vertical" size={10} style={{ width: '100%' }}>
          <AntAlert
            type="error"
            showIcon
            title={`${bus.code} (${bus.plateNumber}) · ${t('demo.simulatedData')}`}
            description="Submitting triggers an immediate high-priority alert in Admin Dashboard & Control Tower."
          />
          <Segmented<'breakdown' | 'emergency_sos' | 'medical'>
            block
            value={sosKind}
            onChange={setSosKind}
            options={[
              { label: 'Breakdown', value: 'breakdown' },
              { label: 'Emergency SOS', value: 'emergency_sos' },
              { label: 'Medical', value: 'medical' },
            ]}
          />
          <Input.TextArea
            rows={3}
            placeholder="Location & brief status note (optional)..."
            value={sosNote}
            onChange={(e) => setSosNote(e.target.value)}
          />
        </Space>
      </Modal>

      <Modal
        title={
          <Space size={8}>
            <QrcodeOutlined style={{ color: '#06B6D4' }} />
            <span>{t('qr.confirmTitle')}</span>
          </Space>
        }
        open={Boolean(urlScanPrompt)}
        onCancel={handleDismissUrlScan}
        footer={null}
        width={430}
        destroyOnHidden
      >
        {urlScanPrompt && (
          <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            <AntAlert
              type={urlScanPrompt.isParentSkipped ? 'warning' : 'info'}
              showIcon
              title={`Mark ${urlScanPrompt.studentId} (${urlScanPrompt.studentName}) as Boarded / Dropped Off?`}
              description={
                urlScanPrompt.isParentSkipped
                  ? `Notice: Parent marked ${urlScanPrompt.studentName} Absent Today (${urlScanPrompt.skipDate ?? ''}).`
                  : `Bus ${urlScanPrompt.busCode} · QR link detected`
              }
            />

            <div>
              <Text
                type="secondary"
                style={{ fontSize: 12, display: 'block', marginBottom: 4 }}
              >
                {t('qr.selectStop')}
              </Text>
              <Select
                style={{ width: '100%' }}
                value={urlStopOverride || urlScanPrompt.defaultStopName}
                onChange={setUrlStopOverride}
                options={
                  urlScanPrompt.stopOptions.length > 0
                    ? urlScanPrompt.stopOptions
                    : [
                        {
                          value: urlScanPrompt.defaultStopName,
                          label: urlScanPrompt.defaultStopName,
                        },
                      ]
                }
              />
            </div>

            <Flex gap={8} wrap="wrap">
              <Button
                type="primary"
                block
                style={{ flex: 1, height: 42, fontWeight: 600 }}
                loading={urlScanSubmitting}
                disabled={urlScanPrompt.isParentSkipped}
                onClick={() => void handleConfirmUrlAttendance('boarded')}
              >
                {t('status.boarded')}
              </Button>
              <Button
                type="primary"
                block
                style={{
                  flex: 1,
                  height: 42,
                  fontWeight: 600,
                  backgroundColor: '#10B981',
                  borderColor: '#10B981',
                }}
                loading={urlScanSubmitting}
                disabled={urlScanPrompt.isParentSkipped}
                onClick={() => void handleConfirmUrlAttendance('dropped_off')}
              >
                {t('status.droppedOff')}
              </Button>
            </Flex>
            <Button block onClick={handleDismissUrlScan}>
              {t('common.cancel')}
            </Button>
          </Space>
        )}
      </Modal>

      <Modal
        title={
          <Space size={8}>
            <QrcodeOutlined style={{ color: '#06B6D4' }} />
            <span>
              {t('qr.scanTitle')} · {bus.code}
            </span>
          </Space>
        }
        open={qrModalOpen}
        onCancel={() => setQrModalOpen(false)}
        footer={null}
        width={480}
        destroyOnHidden
      >
        <StudentQrScannerPanel
          bus={bus}
          stops={busStops}
          allStudents={students}
          busStudents={busStudents}
          driverUid={driverUid}
          driverName={driver.name}
          nextStop={nextStop}
          active={qrModalOpen}
        />
      </Modal>
    </RightSidebarLayout>
  );
}
