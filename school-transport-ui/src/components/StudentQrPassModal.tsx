import { CopyOutlined, LinkOutlined, QrcodeOutlined } from '@ant-design/icons';
import { App as AntdApp, Button, Card, Flex, Modal, Space, Tag, Typography } from 'antd';
import { QRCodeSVG } from 'qrcode.react';
import { memo, useMemo } from 'react';
import { useT } from '../store/useTransportStore';
import type { BoardingStatus, Bus, SchoolCampus, Stop, Student } from '../types/transport';
import {
  buildStudentQrUrl,
  formatAttendanceClock,
} from '../utils/qrAttendance';
import { RelativeTime } from './RelativeTime';

const { Title, Text } = Typography;

interface StudentQrPassCardProps {
  student: Student;
  bus: Bus;
  qrPayload: string;
  boardingLabel: string;
  boardingColor: string;
  lastAttendanceAt?: number;
  onOpenModal: () => void;
}

export const StudentQrPassCard = memo(function StudentQrPassCard({
  student,
  qrPayload,
  boardingLabel,
  boardingColor,
  lastAttendanceAt,
  onOpenModal,
}: StudentQrPassCardProps) {
  const t = useT();
  const studentQrCode = `QR-${student.id.toUpperCase()}`;

  return (
    <Card
      size="small"
      variant="borderless"
      className="elevated-card"
      style={{ height: '100%' }}
      title={
        <Space size={6}>
          <QrcodeOutlined style={{ color: '#0d9488' }} />
          <span>{t('parent.studentQrPass')}</span>
        </Space>
      }
      extra={
        <Tag color="cyan" variant="filled" style={{ marginInlineEnd: 0 }}>
          {studentQrCode}
        </Tag>
      }
      styles={{ body: { padding: 14 } }}
    >
      <Space orientation="vertical" size={10} style={{ width: '100%' }}>
        <Flex align="center" gap={12}>
          <button
            type="button"
            onClick={onOpenModal}
            aria-label={t('qr.openPass')}
            style={{
              background: '#ffffff',
              padding: 6,
              borderRadius: 10,
              border: '1px solid rgba(148,163,184,0.35)',
              cursor: 'pointer',
              display: 'inline-flex',
              flexShrink: 0,
            }}
          >
            <QRCodeSVG
              value={qrPayload}
              size={84}
              level="M"
              includeMargin
              bgColor="#ffffff"
              fgColor="#0f172a"
            />
          </button>

          <div style={{ minWidth: 0, flex: 1 }}>
            <Space size={4} wrap>
              <Tag
                color={boardingColor}
                variant="filled"
                style={{ marginInlineEnd: 0, fontSize: 11 }}
              >
                {boardingLabel}
              </Tag>
            </Space>
            <div style={{ marginTop: 4 }}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block' }}>
                ID: <strong>{student.id}</strong> · Seat #{student.seatNumber ?? '—'}
              </Text>
              {lastAttendanceAt ? (
                <Text type="secondary" style={{ fontSize: 11, display: 'block' }}>
                  {formatAttendanceClock(lastAttendanceAt)} ·{' '}
                  <RelativeTime timestamp={lastAttendanceAt} />
                </Text>
              ) : (
                <Text type="secondary" style={{ fontSize: 11, display: 'block' }}>
                  Tap to enlarge for driver scan
                </Text>
              )}
            </div>
          </div>
        </Flex>

        <Button
          type="primary"
          ghost
          block
          icon={<QrcodeOutlined />}
          onClick={onOpenModal}
        >
          {t('qr.openPass')}
        </Button>
      </Space>
    </Card>
  );
});

interface StudentQrPassModalProps {
  open: boolean;
  onClose: () => void;
  student: Student;
  bus: Bus;
  school: SchoolCampus;
  studentStop?: Stop;
  lastAttendanceAt?: number;
  lastAttendanceStop?: string;
}

export const StudentQrPassModal = memo(function StudentQrPassModal({
  open,
  onClose,
  student,
  bus,
  school,
  studentStop,
  lastAttendanceAt,
  lastAttendanceStop,
}: StudentQrPassModalProps) {
  const t = useT();
  const { message } = AntdApp.useApp();
  const studentQrCode = `QR-${student.id.toUpperCase()}`;

  const qrUrl = useMemo(
    () => buildStudentQrUrl(student.id, bus.id),
    [student.id, bus.id],
  );

  const handleCopyUrl = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(qrUrl).then(() => {
        void message.success('QR pass link copied to clipboard.');
      });
    }
  };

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

  return (
    <Modal
      title={
        <Space size={8} wrap>
          <QrcodeOutlined style={{ color: '#0d9488' }} />
          <span>{t('parent.studentQrPass')}</span>
          <Tag color={boardingInfo.color} variant="filled">
            {boardingInfo.label}
          </Tag>
        </Space>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width={400}
    >
      <Space
        orientation="vertical"
        size={12}
        style={{ width: '100%', textAlign: 'center' }}
      >
        <div
          style={{
            background: '#ffffff',
            padding: 16,
            borderRadius: 16,
            border: '1px solid rgba(148,163,184,0.35)',
            display: 'inline-block',
            margin: '0 auto',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
          }}
        >
          <QRCodeSVG
            value={qrUrl}
            size={232}
            level="M"
            includeMargin
            bgColor="#ffffff"
            fgColor="#0f172a"
            title={`${student.name} (${studentQrCode})`}
          />
        </div>

        <div>
          <Title level={5} style={{ margin: 0 }}>
            {student.name}
          </Title>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {student.grade} · {school.shortName}
          </Text>
        </div>

        <Card size="small" styles={{ body: { padding: 10, textAlign: 'left' } }}>
          <Flex justify="space-between" style={{ marginBottom: 4 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Pass Code
            </Text>
            <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
              {studentQrCode}
            </Tag>
          </Flex>
          <Flex justify="space-between" style={{ marginBottom: 4 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Assigned Bus
            </Text>
            <Text strong style={{ fontSize: 12 }}>
              {bus.code} ({bus.id}) · Seat #{student.seatNumber ?? '—'}
            </Text>
          </Flex>
          <Flex justify="space-between" style={{ marginBottom: 4 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Stop
            </Text>
            <Text strong style={{ fontSize: 12 }}>
              {lastAttendanceStop || studentStop?.name || '—'}
            </Text>
          </Flex>
          <Flex justify="space-between" align="center">
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t('qr.lastAttendanceUpdate')}
            </Text>
            <Text strong style={{ fontSize: 12 }}>
              {lastAttendanceAt ? (
                <>
                  {formatAttendanceClock(lastAttendanceAt)} ·{' '}
                  <RelativeTime timestamp={lastAttendanceAt} />
                </>
              ) : (
                boardingInfo.label
              )}
            </Text>
          </Flex>
        </Card>

        <Card size="small" styles={{ body: { padding: '8px 10px', textAlign: 'left' } }}>
          <Flex justify="space-between" align="center" style={{ marginBottom: 4 }}>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {t('qr.encodedPayload')}
            </Text>
            <Space size={4}>
              <Button
                size="small"
                type="link"
                icon={<CopyOutlined />}
                onClick={handleCopyUrl}
                style={{ padding: 0, height: 'auto', fontSize: 11 }}
              >
                {t('qr.copyLink')}
              </Button>
              <Button
                size="small"
                type="link"
                icon={<LinkOutlined />}
                href={qrUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ padding: 0, height: 'auto', fontSize: 11 }}
              >
                Open
              </Button>
            </Space>
          </Flex>
          <Text code style={{ fontSize: 11, wordBreak: 'break-all' }}>
            {qrUrl}
          </Text>
        </Card>
      </Space>
    </Modal>
  );
});
