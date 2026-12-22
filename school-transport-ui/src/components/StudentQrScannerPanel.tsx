import {
  CameraOutlined,
  CheckCircleOutlined,
  QrcodeOutlined,
  StopOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  Alert as AntAlert,
  App as AntdApp,
  Button,
  Card,
  Flex,
  Input,
  Segmented,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import type { Html5Qrcode } from 'html5-qrcode';
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isFirebaseConfigured } from '../lib/firebase';
import { recordQrAttendanceInFirestore } from '../services/transportService';
import { useT, useTransportStore } from '../store/useTransportStore';
import type { Bus, Stop, Student } from '../types/transport';
import { RelativeTime } from './RelativeTime';
import {
  buildStudentQrUrl,
  formatAttendanceClock,
  parseScannedQrInput,
} from '../utils/qrAttendance';

const { Text } = Typography;

type QrActionStatus = 'boarded' | 'dropped_off';

interface StudentQrScannerPanelProps {
  bus: Bus;
  stops: Stop[];
  allStudents: Student[];
  busStudents: Student[];
  driverUid: string;
  driverName: string;
  nextStop: Stop | null;
  active?: boolean;
  compact?: boolean;
}

export const StudentQrScannerPanel = memo(function StudentQrScannerPanel({
  bus,
  stops,
  allStudents,
  busStudents,
  driverUid,
  driverName,
  nextStop,
  active = true,
  compact = false,
}: StudentQrScannerPanelProps) {
  const t = useT();
  const { message } = AntdApp.useApp();

  const rawId = useId();
  const scannerElementId = `student-qr-reader-${rawId.replaceAll(':', '')}`;

  const recordStudentAttendanceLog = useTransportStore(
    (s) => s.recordStudentAttendanceLog,
  );
  const attendanceLogs = useTransportStore((s) => s.attendanceLogs);

  const [actionStatus, setActionStatus] = useState<QrActionStatus>('boarded');
  const [selectedStopMode, setSelectedStopMode] = useState<string>('auto');
  const [manualInput, setManualInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [cameraState, setCameraState] = useState<
    'idle' | 'starting' | 'scanning'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>(
    [],
  );
  const [selectedCameraId, setSelectedCameraId] = useState<string | undefined>(
    undefined,
  );
  const [lastScannedBanner, setLastScannedBanner] = useState<{
    studentName: string;
    status: QrActionStatus;
    stopName: string;
    timestamp: number;
    syncedToFirestore: boolean;
  } | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const mountedRef = useRef(true);
  const lastCamScanRef = useRef<{ key: string; at: number } | null>(null);

  const stopById = useMemo(
    () => new Map(stops.map((s) => [s.id, s])),
    [stops],
  );

  const nextStopName = nextStop?.name;

  const resolveStopName = useCallback(
    (student: Student): string => {
      if (selectedStopMode !== 'auto') return selectedStopMode;
      const studentStop = stopById.get(student.stopId);
      if (studentStop?.name) return studentStop.name;
      if (nextStopName) return nextStopName;
      return stops[0]?.name ?? 'Route Stop';
    },
    [selectedStopMode, stopById, nextStopName, stops],
  );

  const processDecodedQr = useCallback(
    async (
      rawText: string,
      source: 'qr_scan' | 'manual',
      overrideStatus?: QrActionStatus,
    ) => {
      const parsed = parseScannedQrInput(rawText);
      const token = (parsed.studentId ?? parsed.rawText)
        .trim()
        .toLowerCase()
        .replace(/^qr-/, '');

      if (!token) {
        void message.warning('Enter or scan a valid student QR pass.');
        return;
      }

      const matchedFromStore =
        busStudents.find(
          (s) =>
            s.id.toLowerCase() === token ||
            s.name.toLowerCase().includes(token),
        ) ??
        allStudents.find(
          (s) =>
            s.id.toLowerCase() === token ||
            s.name.toLowerCase().includes(token),
        );

      const matchedFromLogs = !matchedFromStore
        ? attendanceLogs.find((log) => log.studentId.toLowerCase() === token)
        : undefined;

      const knownSeedName =
        token === 'stu-101'
          ? 'Kavin Raj'
          : token === 'stu-102'
            ? 'Meera Krishnan'
            : undefined;

      const isStructuredPayload = Boolean(parsed.studentId);

      if (!matchedFromStore && !matchedFromLogs && !knownSeedName && !isStructuredPayload) {
        void message.warning(
          `No matching student found for QR pass "${rawText.slice(0, 40)}".`,
        );
        return;
      }

      if (matchedFromStore?.leaveRequest?.isAbsentToday) {
        void message.error(
          `${matchedFromStore.name} was marked Skipped by Parent (${matchedFromStore.leaveRequest.date}).`,
        );
        return;
      }

      const resolvedStudentId =
        matchedFromStore?.id ??
        matchedFromLogs?.studentId ??
        parsed.studentId ??
        token;
      const resolvedStudentName =
        matchedFromStore?.name ??
        matchedFromLogs?.studentName ??
        knownSeedName ??
        resolvedStudentId;
      const targetStatus = overrideStatus ?? actionStatus;
      const targetBusId = parsed.busId || matchedFromStore?.busId || bus.id;
      const stopName = matchedFromStore
        ? resolveStopName(matchedFromStore)
        : selectedStopMode !== 'auto'
          ? selectedStopMode
          : matchedFromLogs?.stopName ?? nextStopName ?? 'Route Stop';
      const now = Date.now();
      const optimisticId = `att-${now}-${resolvedStudentId}`;

      setIsSubmitting(true);

      recordStudentAttendanceLog({
        id: optimisticId,
        studentId: resolvedStudentId,
        studentName: resolvedStudentName,
        busId: targetBusId,
        stopName,
        status: targetStatus,
        markedBy: driverUid,
        markedByName: driverName,
        timestamp: now,
        date: new Date(now).toISOString().slice(0, 10),
        source,
      });

      let syncedToFirestore = false;
      if (isFirebaseConfigured) {
        try {
          const saved = await recordQrAttendanceInFirestore({
            studentId: resolvedStudentId,
            studentName: resolvedStudentName,
            busId: targetBusId,
            stopName,
            status: targetStatus,
            markedBy: driverUid,
            markedByName: driverName,
            source,
          });
          recordStudentAttendanceLog(saved);
          syncedToFirestore = true;
        } catch {
          syncedToFirestore = false;
        }
      }

      if (!mountedRef.current) return;
      setIsSubmitting(false);
      setManualInput('');
      setLastScannedBanner({
        studentName: resolvedStudentName,
        status: targetStatus,
        stopName,
        timestamp: now,
        syncedToFirestore,
      });

      const statusText =
        targetStatus === 'boarded'
          ? t('status.boarded')
          : t('status.droppedOff');
      const busMismatchNote =
        matchedFromStore && matchedFromStore.busId !== bus.id
          ? ` (Assigned bus: ${matchedFromStore.busId})`
          : '';

      void message.success(
        `${resolvedStudentName} marked ${statusText} at ${stopName}${busMismatchNote}.`,
      );
    },
    [
      actionStatus,
      allStudents,
      attendanceLogs,
      bus.id,
      busStudents,
      driverName,
      driverUid,
      message,
      nextStopName,
      recordStudentAttendanceLog,
      resolveStopName,
      selectedStopMode,
      t,
    ],
  );

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (mountedRef.current) {
      setCameraState('idle');
    }
    if (!instance) return;

    try {
      const { Html5QrcodeScannerState } = await import('html5-qrcode');
      const st = instance.getState();
      if (
        st === Html5QrcodeScannerState.SCANNING ||
        st === Html5QrcodeScannerState.PAUSED
      ) {
        await instance.stop();
      }
    } catch {
      // Stream may already be stopped
    }

    try {
      instance.clear();
    } catch {
      // Element may already be cleaned
    }
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraError(t('qr.cameraUnavailable'));
      return;
    }

    await stopCamera();
    if (!mountedRef.current) return;
    setCameraState('starting');

    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      if (!mountedRef.current) return;

      const detected = await Html5Qrcode.getCameras().catch(() => []);
      if (!mountedRef.current) return;

      if (detected.length > 0) {
        setCameras(
          detected.map((c, idx) => ({
            id: c.id,
            label: c.label || `Camera ${idx + 1}`,
          })),
        );
      }

      if (detected.length === 0) {
        setCameraState('idle');
        setCameraError(t('qr.cameraUnavailable'));
        return;
      }

      const targetCam = selectedCameraId ?? detected[0].id;
      if (!selectedCameraId) {
        setSelectedCameraId(targetCam);
      }

      const html5Qr = new Html5Qrcode(scannerElementId, false);
      scannerRef.current = html5Qr;

      await html5Qr.start(
        targetCam,
        {
          fps: 10,
          qrbox: { width: compact ? 175 : 210, height: compact ? 175 : 210 },
          aspectRatio: 1.33,
        },
        (decodedText) => {
          const now = Date.now();
          const key = `${actionStatus}:${decodedText}`;
          if (
            lastCamScanRef.current &&
            lastCamScanRef.current.key === key &&
            now - lastCamScanRef.current.at < 2500
          ) {
            return;
          }
          lastCamScanRef.current = { key, at: now };
          void processDecodedQr(decodedText, 'qr_scan');
        },
        () => {
          // Per-frame decode miss is expected while aiming camera
        },
      );

      if (mountedRef.current) {
        setCameraState('scanning');
      } else {
        await stopCamera();
      }
    } catch (err) {
      await stopCamera();
      if (!mountedRef.current) return;
      const errMsg = err instanceof Error ? err.message : '';
      setCameraError(
        errMsg ? `${t('qr.cameraUnavailable')} (${errMsg})` : t('qr.cameraUnavailable'),
      );
    }
  }, [
    actionStatus,
    compact,
    processDecodedQr,
    scannerElementId,
    selectedCameraId,
    stopCamera,
    t,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!active && cameraState !== 'idle') {
      void stopCamera();
    }
  }, [active, cameraState, stopCamera]);

  const simulateTargetStudent = useMemo(() => {
    const activePool = busStudents.filter(
      (s) => !s.leaveRequest?.isAbsentToday,
    );
    const pool = activePool.length > 0 ? activePool : busStudents;
    if (pool.length === 0) return allStudents[0] ?? null;
    if (actionStatus === 'boarded') {
      return pool.find((s) => s.boardingStatus !== 'boarded') ?? pool[0];
    }
    return pool.find((s) => s.boardingStatus === 'boarded') ?? pool[0];
  }, [actionStatus, busStudents, allStudents]);

  const handleSimulateScan = useCallback(() => {
    if (!simulateTargetStudent) {
      void message.warning('No students available to simulate QR scan.');
      return;
    }
    const simulatedUrl = buildStudentQrUrl(simulateTargetStudent.id, bus.id);
    setManualInput(simulatedUrl);
    void processDecodedQr(simulatedUrl, 'qr_scan');
  }, [simulateTargetStudent, bus.id, message, processDecodedQr]);

  const recentBusAttendance = useMemo(
    () => attendanceLogs.filter((l) => l.busId === bus.id).slice(0, 4),
    [attendanceLogs, bus.id],
  );

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      {/* Mode & Stop Selector */}
      <Flex gap={8} wrap="wrap" align="center">
        <Segmented<QrActionStatus>
          size="middle"
          value={actionStatus}
          onChange={setActionStatus}
          options={[
            { label: t('status.boarded'), value: 'boarded' },
            { label: t('status.droppedOff'), value: 'dropped_off' },
          ]}
        />
        <Select
          size="middle"
          value={selectedStopMode}
          onChange={setSelectedStopMode}
          style={{ flex: 1, minWidth: 165 }}
          aria-label={t('qr.selectStop')}
          options={[
            {
              value: 'auto',
              label: nextStop
                ? `Auto (${nextStop.name})`
                : "Auto (Student's Stop)",
            },
            ...stops.map((st) => ({
              value: st.name,
              label: `#${st.sequence} ${st.name}`,
            })),
          ]}
        />
      </Flex>

      {/* Camera Scanner Viewport */}
      <Card
        size="small"
        variant="outlined"
        style={{
          borderRadius: 12,
          overflow: 'hidden',
          borderColor:
            cameraState === 'scanning'
              ? 'rgba(6, 182, 212, 0.65)'
              : 'rgba(148, 163, 184, 0.28)',
        }}
        styles={{ body: { padding: 10 } }}
      >
        <Flex
          justify="space-between"
          align="center"
          wrap="wrap"
          gap={8}
          style={{ marginBottom: 8 }}
        >
          <Space size={6}>
            <CameraOutlined style={{ color: '#06B6D4' }} />
            <Text strong style={{ fontSize: 12 }}>
              {t('qr.scanTitle')}
            </Text>
            {cameraState === 'scanning' && (
              <Tag color="processing" variant="filled" style={{ fontSize: 10 }}>
                LIVE CAMERA
              </Tag>
            )}
          </Space>

          <Space size={6}>
            {cameras.length > 1 && (
              <Select
                size="small"
                style={{ width: 130 }}
                value={selectedCameraId}
                disabled={cameraState === 'scanning'}
                onChange={setSelectedCameraId}
                options={cameras.map((c) => ({
                  value: c.id,
                  label: c.label,
                }))}
              />
            )}
            {cameraState === 'idle' ? (
              <Button
                size="small"
                type="primary"
                icon={<CameraOutlined />}
                onClick={() => void startCamera()}
              >
                {t('qr.startCamera')}
              </Button>
            ) : (
              <Button
                size="small"
                danger
                icon={<StopOutlined />}
                onClick={() => void stopCamera()}
              >
                {t('qr.stopCamera')}
              </Button>
            )}
          </Space>
        </Flex>

        <div
          style={{
            position: 'relative',
            borderRadius: 10,
            overflow: 'hidden',
            background: '#0b1120',
            minHeight: cameraState === 'idle' ? (compact ? 110 : 140) : 220,
            border: '1px dashed rgba(56, 189, 248, 0.35)',
          }}
        >
          {/* Container exclusively managed by html5-qrcode */}
          <div id={scannerElementId} style={{ width: '100%' }} />

          {cameraState === 'idle' && (
            <Flex
              vertical
              align="center"
              justify="center"
              gap={6}
              style={{
                position: 'absolute',
                inset: 0,
                padding: 12,
                textAlign: 'center',
              }}
            >
              <QrcodeOutlined style={{ fontSize: 28, color: '#38bdf8' }} />
              <Text style={{ color: '#cbd5e1', fontSize: 12 }}>
                Tap &ldquo;{t('qr.startCamera')}&rdquo; to scan a student QR pass, or use{' '}
                <strong>{t('qr.simulateScan')}</strong> below.
              </Text>
            </Flex>
          )}
        </div>

        {cameraError && (
          <AntAlert
            type="info"
            showIcon
            style={{ marginTop: 8, borderRadius: 8 }}
            title={cameraError}
          />
        )}
      </Card>

      {/* Manual Code Entry & Simulate Scan Fallback */}
      <Flex gap={8} wrap="wrap">
        <Input
          style={{ flex: 1, minWidth: 200 }}
          placeholder={t('qr.manualPlaceholder')}
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          onPressEnter={() => void processDecodedQr(manualInput, 'manual')}
        />
        <Button
          type="primary"
          loading={isSubmitting}
          disabled={!manualInput.trim()}
          onClick={() => void processDecodedQr(manualInput, 'manual')}
        >
          {t('qr.verifyScan')}
        </Button>
        <Button
          type="default"
          icon={<ThunderboltOutlined />}
          loading={isSubmitting}
          onClick={handleSimulateScan}
          style={{
            borderColor: '#06B6D4',
            color: '#06B6D4',
          }}
        >
          {t('qr.simulateScan')}
        </Button>
      </Flex>

      {lastScannedBanner && (
        <AntAlert
          type="success"
          showIcon
          icon={<CheckCircleOutlined />}
          style={{ borderRadius: 10 }}
          title={`${lastScannedBanner.studentName} · ${
            lastScannedBanner.status === 'boarded'
              ? t('status.boarded')
              : t('status.droppedOff')
          } (${lastScannedBanner.stopName})`}
          description={`${formatAttendanceClock(lastScannedBanner.timestamp)} · ${
            lastScannedBanner.syncedToFirestore
              ? 'Saved to Cloud Firestore attendance'
              : 'Recorded in live session'
          }`}
        />
      )}

      {/* Live Bus Student Boarding Checklist */}
      <div style={{ maxHeight: compact ? 185 : 230, overflowY: 'auto' }}>
        <Space orientation="vertical" size={6} style={{ width: '100%' }}>
          {busStudents.map((stu) => {
            const isSkipped = Boolean(stu.leaveRequest?.isAbsentToday);
            const statusColor = isSkipped
              ? 'warning'
              : stu.boardingStatus === 'boarded'
                ? 'processing'
                : stu.boardingStatus === 'dropped_off'
                  ? 'success'
                  : stu.boardingStatus === 'absent'
                    ? 'error'
                    : 'default';
            const statusLabel = isSkipped
              ? t('leave.skippedByParent')
              : stu.boardingStatus === 'boarded'
                ? t('status.boarded')
                : stu.boardingStatus === 'dropped_off'
                  ? t('status.droppedOff')
                  : stu.boardingStatus === 'absent'
                    ? t('status.absent')
                    : t('status.waiting');

            return (
              <Flex
                key={stu.id}
                justify="space-between"
                align="center"
                gap={8}
                className={`ping-feed-row${isSkipped ? ' is-parent-skipped' : ''}`}
              >
                <div style={{ minWidth: 0 }}>
                  <Space size={6} wrap>
                    <Text strong style={{ fontSize: 12 }}>
                      {stu.name}
                    </Text>
                    <Tag
                      color={statusColor}
                      variant="filled"
                      style={{ marginInlineEnd: 0, fontSize: 10 }}
                    >
                      {statusLabel}
                    </Tag>
                  </Space>
                  <div>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      QR-{stu.id.toUpperCase()} · Seat #{stu.seatNumber ?? '—'}
                      {stu.lastAttendanceAt && (
                        <>
                          {' '}
                          · <RelativeTime timestamp={stu.lastAttendanceAt} />
                        </>
                      )}
                    </Text>
                  </div>
                </div>

                {!isSkipped && (
                  <Button
                    size="small"
                    type={
                      stu.boardingStatus === actionStatus ? 'default' : 'primary'
                    }
                    onClick={() =>
                      void processDecodedQr(
                        JSON.stringify({
                          studentId: stu.id,
                          busId: bus.id,
                          timestamp: Date.now(),
                        }),
                        'qr_scan',
                      )
                    }
                  >
                    {actionStatus === 'boarded'
                      ? t('status.boarded')
                      : t('status.droppedOff')}
                  </Button>
                )}
              </Flex>
            );
          })}
        </Space>
      </div>

      {!compact && recentBusAttendance.length > 0 && (
        <div>
          <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>
            Recent Scans ({bus.code})
          </Text>
          <Space orientation="vertical" size={4} style={{ width: '100%' }}>
            {recentBusAttendance.map((log) => (
              <Flex
                key={log.id}
                justify="space-between"
                align="center"
                className="ping-feed-row"
              >
                <Text style={{ fontSize: 11 }}>
                  <strong>{log.studentName}</strong> →{' '}
                  <Tag
                    color={log.status === 'boarded' ? 'processing' : 'success'}
                    variant="filled"
                    style={{ fontSize: 10, marginInlineEnd: 4 }}
                  >
                    {log.status === 'boarded'
                      ? t('status.boarded')
                      : t('status.droppedOff')}
                  </Tag>
                  {log.stopName}
                </Text>
                <Text type="secondary" style={{ fontSize: 10 }}>
                  {formatAttendanceClock(log.timestamp)}
                </Text>
              </Flex>
            ))}
          </Space>
        </div>
      )}
    </Space>
  );
});
