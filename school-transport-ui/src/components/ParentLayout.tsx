import {
  BellOutlined,
  CreditCardOutlined,
  DashboardOutlined,
  DeleteOutlined,
  EnvironmentOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import {
  App as AntdApp,
  Badge,
  Button,
  Drawer,
  Flex,
  Input,
  Modal,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isFirebaseConfigured } from '../lib/firebase';
import { subscribeToPayments } from '../services/paymentService';
import {
  signOutUser,
  subscribeRoutesFromFirestore,
  subscribeToBusLocation,
  subscribeToNotifications,
  subscribeToStudentAttendance,
} from '../services/transportService';
import { useT, useTransportStore } from '../store/useTransportStore';
import { RelativeTime } from './RelativeTime';
import { RightSidebarLayout } from './RightSidebarLayout';
import type { SidebarNavGroup } from './RightSidebarLayout';

const { Text } = Typography;

interface ParentLayoutProps {
  children: React.ReactNode;
  headerCenter?: React.ReactNode;
  onJumpToPrivacy?: () => void;
}

export const ParentLayout = memo(function ParentLayout({
  children,
  headerCenter,
  onJumpToPrivacy,
}: ParentLayoutProps) {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const { message, notification } = AntdApp.useApp();

  const session = useTransportStore((s) => s.session);
  const schools = useTransportStore((s) => s.schools);
  const buses = useTransportStore((s) => s.buses);
  const students = useTransportStore((s) => s.students);
  const alerts = useTransportStore((s) => s.alerts);
  const geofenceNotifications = useTransportStore(
    (s) => s.geofenceNotifications,
  );
  const payments = useTransportStore((s) => s.payments);
  const selectedStudentId = useTransportStore((s) => s.selectedParentStudentId);
  const submitDeletionRequest = useTransportStore(
    (s) => s.submitDeletionRequest,
  );
  const applyRemoteBusLocation = useTransportStore(
    (s) => s.applyRemoteBusLocation,
  );
  const mergeRemoteRoutes = useTransportStore((s) => s.mergeRemoteRoutes);
  const mergeRemoteAttendance = useTransportStore(
    (s) => s.mergeRemoteAttendance,
  );
  const mergeRemoteGeofenceNotifications = useTransportStore(
    (s) => s.mergeRemoteGeofenceNotifications,
  );
  const mergeRemotePayments = useTransportStore((s) => s.mergeRemotePayments);
  const logout = useTransportStore((s) => s.logout);

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [deletionReason, setDeletionReason] = useState('');
  const hydratedBusNotifsRef = useRef<string | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());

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

  const dueInvoice = useMemo(
    () =>
      payments.find(
        (p) =>
          p.studentId === student.id &&
          (p.status === 'pending' ||
            p.status === 'overdue' ||
            p.status === 'failed'),
      ) ?? null,
    [payments, student.id],
  );

  const busGeofenceNotifications = useMemo(
    () => geofenceNotifications.filter((n) => n.busId === bus.id),
    [geofenceNotifications, bus.id],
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
            : a.category === 'stale' || a.category === 'leave'
              ? 'warning'
              : a.category === 'completion'
                ? 'success'
                : 'processing',
        title: a.title,
        detail: a.detail,
        timestamp: a.timestamp,
      }));

    const geoItems = busGeofenceNotifications.map((g) => ({
      key: `gf-${g.id}`,
      badgeLabel:
        g.type === 'arrived'
          ? t('geofence.arrived').toUpperCase()
          : t('geofence.approaching').toUpperCase(),
      badgeColor: g.type === 'arrived' ? 'success' : 'processing',
      title: g.stopName,
      detail: g.message,
      timestamp: g.timestamp,
    }));

    return [...geoItems, ...alertItems].sort(
      (a, b) => b.timestamp - a.timestamp,
    );
  }, [alerts, bus.id, student.id, busGeofenceNotifications, t]);

  // Brief real-time toast banner whenever a new geofence arrival/approaching alert arrives
  useEffect(() => {
    if (hydratedBusNotifsRef.current !== bus.id) {
      hydratedBusNotifsRef.current = bus.id;
      seenNotifIdsRef.current = new Set(busGeofenceNotifications.map((n) => n.id));
      return;
    }

    const freshItems = busGeofenceNotifications.filter(
      (n) => !seenNotifIdsRef.current.has(n.id),
    );
    if (freshItems.length === 0) return;

    freshItems.forEach((item) => {
      seenNotifIdsRef.current.add(item.id);
      if (item.type === 'arrived') {
        notification.success({
          title: `${t('geofence.arrived')}: ${item.stopName}`,
          description: item.message,
          placement: 'topRight',
          duration: 4.5,
        });
      } else {
        notification.info({
          title: `${t('geofence.approaching')}: ${item.stopName}`,
          description: item.message,
          placement: 'topRight',
          duration: 4,
        });
      }
    });
  }, [busGeofenceNotifications, bus.id, notification, t]);

  const handleLogout = useCallback(() => {
    void signOutUser();
    logout();
    navigate('/login');
  }, [logout, navigate]);

  // Subscribe to Realtime Database child bus coordinates + Firestore routes/attendance/notifications
  useEffect(() => {
    if (!isFirebaseConfigured || !bus?.id || !student?.id) return undefined;
    const noopError = () => {};

    const unsubRtdb = subscribeToBusLocation(
      bus.id,
      (loc) => {
        if (loc) applyRemoteBusLocation(loc);
      },
      noopError,
    );
    const unsubRoutes = subscribeRoutesFromFirestore(
      mergeRemoteRoutes,
      noopError,
    );
    const unsubAttendance = subscribeToStudentAttendance(
      student.id,
      mergeRemoteAttendance,
      noopError,
    );
    const unsubNotifications = subscribeToNotifications(
      mergeRemoteGeofenceNotifications,
      bus.id,
      30,
      noopError,
    );
    const unsubPayments = subscribeToPayments(
      mergeRemotePayments,
      { studentId: student.id, maxItems: 30 },
      noopError,
    );

    return () => {
      unsubRtdb();
      unsubRoutes();
      unsubAttendance();
      unsubNotifications();
      unsubPayments();
    };
  }, [
    bus?.id,
    student?.id,
    applyRemoteBusLocation,
    mergeRemoteAttendance,
    mergeRemoteGeofenceNotifications,
    mergeRemotePayments,
    mergeRemoteRoutes,
  ]);

  const handleOpenPrivacy = useCallback(() => {
    if (onJumpToPrivacy) {
      onJumpToPrivacy();
      return;
    }
    setPrivacyModalOpen(true);
  }, [onJumpToPrivacy]);

  const navGroups = useMemo<SidebarNavGroup[]>(
    () => [
      {
        key: 'parent-main',
        heading: t('nav.group.parentMenu'),
        items: [
          {
            key: '/parent',
            label: t('nav.dashboard'),
            icon: <DashboardOutlined />,
            active: location.pathname === '/parent',
            onClick: () => navigate('/parent'),
          },
          {
            key: '/parent/tracker',
            label: t('nav.liveTracker'),
            icon: <EnvironmentOutlined />,
            active: location.pathname === '/parent/tracker',
            onClick: () => navigate('/parent/tracker'),
          },
          {
            key: '/parent/payments',
            label: t('nav.feesReceipts'),
            icon: <CreditCardOutlined />,
            active: location.pathname === '/parent/payments',
            badgeCount: dueInvoice ? 1 : 0,
            badgeColor: '#d97706',
            onClick: () => navigate('/parent/payments'),
          },
          {
            key: 'parent-notifications',
            label: t('nav.notifications'),
            icon: <BellOutlined />,
            badgeCount: parentNotifications.length,
            badgeColor: '#10B981',
            onClick: () => setNotificationsOpen(true),
          },
          {
            key: 'parent-privacy',
            label: t('nav.privacy'),
            icon: <SafetyCertificateOutlined />,
            onClick: handleOpenPrivacy,
          },
        ],
      },
    ],
    [
      t,
      location.pathname,
      navigate,
      dueInvoice,
      parentNotifications.length,
      handleOpenPrivacy,
    ],
  );

  const handleConfirmDeletion = () => {
    const res = submitDeletionRequest(student.id, deletionReason);
    if (res.ok) {
      message.success(
        `Location data deletion request submitted for ${student.name}.`,
      );
      setPrivacyModalOpen(false);
      setDeletionReason('');
    } else {
      message.warning(res.error ?? 'Unable to submit deletion request.');
    }
  };

  return (
    <RightSidebarLayout
      roleLabel="PARENT"
      roleColor="#10B981"
      userName={student.parentName}
      userSubtitle={`${student.name} (${student.grade}) · ${bus.code}`}
      onLogout={handleLogout}
      navGroups={navGroups}
      headerLeftExtra={
        <Space size={6} className="header-compact-meta">
          <Tag color="geekblue" variant="filled" style={{ marginInlineEnd: 0 }}>
            {school.shortName}
          </Tag>
          <Text strong style={{ fontSize: 12 }} className="header-hide-sm">
            {student.name} · {bus.code}
          </Text>
        </Space>
      }
      headerCenter={headerCenter}
      headerRightExtra={
        <Tooltip title={t('nav.notifications')}>
          <Badge
            count={parentNotifications.length}
            size="small"
            color="#10B981"
          >
            <Button
              size="small"
              shape="circle"
              icon={<BellOutlined />}
              onClick={() => setNotificationsOpen(true)}
              aria-label={t('nav.notifications')}
            />
          </Badge>
        </Tooltip>
      }
    >
      {children}

      <Drawer
        title={
          <Space size={8}>
            <BellOutlined style={{ color: '#10B981' }} />
            <span>{t('parent.notificationCenter')}</span>
          </Space>
        }
        placement="right"
        size={400}
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
      >
        <Space orientation="vertical" size={8} style={{ width: '100%' }}>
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
      </Drawer>

      <Modal
        title={t('parent.requestDeletion')}
        open={privacyModalOpen}
        onCancel={() => setPrivacyModalOpen(false)}
        onOk={handleConfirmDeletion}
        okText={t('parent.requestDeletion')}
        okButtonProps={{
          danger: true,
          icon: <DeleteOutlined />,
        }}
      >
        <Space orientation="vertical" size={10} style={{ width: '100%' }}>
          <Text>
            Submit a formal request to purge historical location access logs and
            boarding telemetry for <strong>{student.name}</strong> ({bus.code}).
          </Text>
          <Input.TextArea
            rows={3}
            placeholder="Optional reason..."
            value={deletionReason}
            onChange={(e) => setDeletionReason(e.target.value)}
          />
        </Space>
      </Modal>
    </RightSidebarLayout>
  );
});
