import {
  AuditOutlined,
  BankOutlined,
  BellOutlined,
  ControlOutlined,
  DashboardOutlined,
  DeleteOutlined,
  DollarOutlined,
  HistoryOutlined,
  NodeIndexOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import {
  Alert as AntAlert,
  App as AntdApp,
  Badge,
  Button,
  Card,
  Drawer,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { isFirebaseConfigured } from '../lib/firebase';
import { subscribeToPayments } from '../services/paymentService';
import {
  signOutUser,
  subscribeAllBusLocationsRtdb,
  subscribeBusesFromFirestore,
  subscribeRoutesFromFirestore,
  subscribeToNotifications,
  subscribeToRecentAttendance,
} from '../services/transportService';
import { useT, useTransportStore } from '../store/useTransportStore';
import type { DeletionRequest, LocationAccessLog } from '../types/transport';
import { AdminCommandPalette } from './AdminCommandPalette';
import { RelativeTime } from './RelativeTime';
import { RightSidebarLayout } from './RightSidebarLayout';
import type { SidebarNavGroup } from './RightSidebarLayout';

const { Text } = Typography;

interface AdminLayoutProps {
  children: React.ReactNode;
  fullBleed?: boolean;
}

export const AdminLayout = memo(function AdminLayout({
  children,
  fullBleed = false,
}: AdminLayoutProps) {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const { message, notification } = AntdApp.useApp();

  const session = useTransportStore((s) => s.session);
  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const buses = useTransportStore((s) => s.buses);
  const students = useTransportStore((s) => s.students);
  const geofenceNotifications = useTransportStore(
    (s) => s.geofenceNotifications,
  );
  const accessLogs = useTransportStore((s) => s.accessLogs);
  const deletionRequests = useTransportStore((s) => s.deletionRequests);

  const setSelectedSchoolId = useTransportStore((s) => s.setSelectedSchoolId);
  const addSchool = useTransportStore((s) => s.addSchool);
  const approveAndPurgeDeletionRequest = useTransportStore(
    (s) => s.approveAndPurgeDeletionRequest,
  );
  const applyRemoteBusLocation = useTransportStore(
    (s) => s.applyRemoteBusLocation,
  );
  const mergeRemoteBuses = useTransportStore((s) => s.mergeRemoteBuses);
  const mergeRemoteRoutes = useTransportStore((s) => s.mergeRemoteRoutes);
  const mergeRemoteAttendance = useTransportStore(
    (s) => s.mergeRemoteAttendance,
  );
  const mergeRemoteGeofenceNotifications = useTransportStore(
    (s) => s.mergeRemoteGeofenceNotifications,
  );
  const mergeRemotePayments = useTransportStore((s) => s.mergeRemotePayments);
  const logout = useTransportStore((s) => s.logout);

  const [logsDrawerOpen, setLogsDrawerOpen] = useState(false);
  const [logSearch, setLogSearch] = useState('');
  const debouncedLogSearch = useDebouncedValue(logSearch, 220);
  const [deletionsDrawerOpen, setDeletionsDrawerOpen] = useState(false);
  const [schoolsModalOpen, setSchoolsModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [schoolForm] = Form.useForm();
  const notifsHydratedRef = useRef(false);
  const seenAdminNotifIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Subscribe to Firestore (buses, routes, attendance) & Realtime Database (locations)
  useEffect(() => {
    if (!isFirebaseConfigured) return undefined;
    const noopError = () => {};

    const unsubBuses = subscribeBusesFromFirestore(mergeRemoteBuses, noopError);
    const unsubRoutes = subscribeRoutesFromFirestore(mergeRemoteRoutes, noopError);
    const unsubAttendance = subscribeToRecentAttendance(
      mergeRemoteAttendance,
      50,
      noopError,
    );
    const unsubNotifications = subscribeToNotifications(
      mergeRemoteGeofenceNotifications,
      undefined,
      50,
      noopError,
    );
    const unsubPayments = subscribeToPayments(
      mergeRemotePayments,
      { maxItems: 80 },
      noopError,
    );
    const unsubLocations = subscribeAllBusLocationsRtdb((locations) => {
      Object.values(locations).forEach((loc) => {
        applyRemoteBusLocation(loc);
      });
    }, noopError);

    return () => {
      unsubBuses();
      unsubRoutes();
      unsubAttendance();
      unsubNotifications();
      unsubPayments();
      unsubLocations();
    };
  }, [
    applyRemoteBusLocation,
    mergeRemoteAttendance,
    mergeRemoteBuses,
    mergeRemoteGeofenceNotifications,
    mergeRemotePayments,
    mergeRemoteRoutes,
  ]);

  // Brief real-time arrival toast when geofence notifications stream into Admin
  useEffect(() => {
    if (!notifsHydratedRef.current) {
      notifsHydratedRef.current = true;
      seenAdminNotifIdsRef.current = new Set(
        geofenceNotifications.map((n) => n.id),
      );
      return;
    }

    const freshItems = geofenceNotifications.filter(
      (n) => !seenAdminNotifIdsRef.current.has(n.id),
    );
    if (freshItems.length === 0) return;

    freshItems.forEach((item) => {
      seenAdminNotifIdsRef.current.add(item.id);
      if (item.type === 'arrived') {
        notification.success({
          title: `${t('geofence.arrived')}: ${item.stopName}`,
          description: item.message,
          placement: 'topRight',
          duration: 4,
        });
      } else {
        notification.info({
          title: `${t('geofence.approaching')}: ${item.stopName}`,
          description: item.message,
          placement: 'topRight',
          duration: 3.5,
        });
      }
    });
  }, [geofenceNotifications, notification, t]);

  const schoolDeletions = useMemo(
    () => deletionRequests.filter((r) => r.schoolId === selectedSchoolId),
    [deletionRequests, selectedSchoolId],
  );
  const pendingDeletions = useMemo(
    () => schoolDeletions.filter((r) => r.status === 'pending').length,
    [schoolDeletions],
  );
  const filteredAccessLogs = useMemo(() => {
    const q = debouncedLogSearch.trim().toLowerCase();
    if (!q) return accessLogs;
    return accessLogs.filter(
      (log) =>
        log.actorName.toLowerCase().includes(q) ||
        log.actorRole.toLowerCase().includes(q) ||
        log.busCode.toLowerCase().includes(q) ||
        (log.studentName ?? '').toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q),
    );
  }, [accessLogs, debouncedLogSearch]);

  const handleCreateSchool = async () => {
    try {
      const vals = await schoolForm.validateFields();
      addSchool({
        code: vals.code.trim().toUpperCase(),
        name: vals.name.trim(),
        shortName: vals.shortName.trim(),
        address: vals.address.trim(),
        contactPhone: vals.contactPhone.trim(),
        coordinates: { lat: Number(vals.lat), lng: Number(vals.lng) },
      });
      message.success(`Added and switched to ${vals.name}.`);
      schoolForm.resetFields();
    } catch {
      // form validation feedback handles missing fields
    }
  };

  const accessLogColumns = useMemo<ColumnsType<LocationAccessLog>>(
    () => [
      {
        title: 'Time',
        dataIndex: 'timestamp',
        key: 'timestamp',
        width: 110,
        render: (ts: number) => (
          <Text type="secondary" style={{ fontSize: 12 }}>
            <RelativeTime timestamp={ts} />
          </Text>
        ),
      },
      {
        title: 'Actor',
        key: 'actor',
        render: (_, rec) => (
          <Space size={6}>
            <Tag
              color={
                rec.actorRole === 'admin'
                  ? 'purple'
                  : rec.actorRole === 'driver'
                    ? 'blue'
                    : rec.actorRole === 'system'
                      ? 'red'
                      : 'cyan'
              }
              variant="filled"
            >
              {rec.actorRole.toUpperCase()}
            </Tag>
            <Text strong style={{ fontSize: 12 }}>
              {rec.actorName}
            </Text>
          </Space>
        ),
      },
      {
        title: 'Target',
        key: 'target',
        render: (_, rec) => (
          <Text style={{ fontSize: 12 }}>
            {rec.busCode}
            {rec.studentName ? ` · ${rec.studentName}` : ''}
          </Text>
        ),
      },
      {
        title: 'Action',
        dataIndex: 'action',
        key: 'action',
        render: (action: string) => (
          <Text style={{ fontSize: 12 }}>{action}</Text>
        ),
      },
      {
        title: 'Status',
        dataIndex: 'status',
        key: 'status',
        width: 100,
        render: (status: LocationAccessLog['status']) => (
          <Tag
            color={
              status === 'purged'
                ? 'gold'
                : status === 'blocked'
                  ? 'error'
                  : 'success'
            }
            variant="filled"
          >
            {status.toUpperCase()}
          </Tag>
        ),
      },
    ],
    [],
  );

  const deletionColumns = useMemo<ColumnsType<DeletionRequest>>(
    () => [
      {
        title: 'Student / Parent',
        key: 'student',
        render: (_, rec) => (
          <div>
            <Text strong>{rec.studentName}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {rec.parentName} ({rec.busCode})
              </Text>
            </div>
          </div>
        ),
      },
      {
        title: 'Reason',
        dataIndex: 'reason',
        key: 'reason',
        render: (r: string) => <Text style={{ fontSize: 12 }}>{r}</Text>,
      },
      {
        title: 'Status / Action',
        key: 'status',
        width: 160,
        render: (_, rec) =>
          rec.status === 'purged' ? (
            <Tag color="success" variant="filled">
              PURGED
            </Tag>
          ) : (
            <Button
              type="primary"
              danger
              size="small"
              icon={<DeleteOutlined />}
              onClick={() => {
                approveAndPurgeDeletionRequest(rec.id);
                message.success(`Purged location data for ${rec.studentName}.`);
              }}
            >
              Approve &amp; Purge
            </Button>
          ),
      },
    ],
    [approveAndPurgeDeletionRequest, message],
  );

  const handleLogout = useCallback(() => {
    void signOutUser();
    logout();
    navigate('/login');
  }, [logout, navigate]);

  const navGroups = useMemo<SidebarNavGroup[]>(
    () => [
      {
        key: 'operations',
        heading: t('nav.group.operations'),
        items: [
          {
            key: '/admin',
            label: t('nav.dashboard'),
            icon: <DashboardOutlined />,
            active: location.pathname === '/admin',
            onClick: () => navigate('/admin'),
          },
          {
            key: '/admin/control-tower',
            label: t('nav.controlTower'),
            icon: <ControlOutlined />,
            active: location.pathname === '/admin/control-tower',
            onClick: () => navigate('/admin/control-tower'),
          },
          {
            key: '/admin/fleet',
            label: t('nav.fleetStudentsRoutes'),
            icon: <TeamOutlined />,
            active: location.pathname === '/admin/fleet',
            onClick: () => navigate('/admin/fleet'),
          },
          {
            key: '/admin/trip-history',
            label: t('nav.tripPlayback'),
            icon: <HistoryOutlined />,
            active: location.pathname === '/admin/trip-history',
            onClick: () => navigate('/admin/trip-history'),
          },
        ],
      },
      {
        key: 'intelligence',
        heading: t('nav.group.intelligenceFinance'),
        items: [
          {
            key: '/admin/ai-optimisation',
            label: t('nav.aiStudio'),
            icon: <NodeIndexOutlined />,
            active: location.pathname === '/admin/ai-optimisation',
            onClick: () => navigate('/admin/ai-optimisation'),
          },
          {
            key: '/admin/safety',
            label: t('nav.safetyAnalytics'),
            icon: <SafetyCertificateOutlined />,
            active: location.pathname === '/admin/safety',
            onClick: () => navigate('/admin/safety'),
          },
          {
            key: '/admin/payments',
            label: t('nav.paymentReports'),
            icon: <DollarOutlined />,
            active: location.pathname === '/admin/payments',
            onClick: () => navigate('/admin/payments'),
          },
        ],
      },
      {
        key: 'admin-security',
        heading: t('nav.group.adminSecurity'),
        items: [
          {
            key: 'manage-schools',
            label: t('admin.manageSchools'),
            icon: <BankOutlined />,
            onClick: () => setSchoolsModalOpen(true),
          },
          {
            key: 'access-logs',
            label: t('nav.accessLogs'),
            icon: <AuditOutlined />,
            badgeCount: accessLogs.length,
            badgeColor: '#2563eb',
            onClick: () => setLogsDrawerOpen(true),
          },
          {
            key: 'privacy-queue',
            label: t('nav.privacyQueue'),
            icon: <DeleteOutlined />,
            badgeCount: pendingDeletions,
            badgeColor: '#ef4444',
            onClick: () => setDeletionsDrawerOpen(true),
          },
        ],
      },
    ],
    [t, location.pathname, navigate, accessLogs.length, pendingDeletions],
  );

  return (
    <RightSidebarLayout
      roleLabel="ADMIN"
      roleColor="blue"
      fullBleed={fullBleed}
      userName={session?.name ?? 'Meenakshi Sundaram'}
      userSubtitle="Transport Ops Admin"
      onLogout={handleLogout}
      navGroups={navGroups}
      headerLeftExtra={
        <Select
          size="small"
          className="header-school-select"
          value={selectedSchoolId}
          onChange={setSelectedSchoolId}
          aria-label={t('admin.schoolSwitcher')}
          options={schools.map((s) => ({
            value: s.id,
            label: s.name,
          }))}
        />
      }
      headerCenter={
        <Button
          size="small"
          className="header-search-pill"
          icon={<SearchOutlined />}
          onClick={() => setPaletteOpen(true)}
        >
          {t('admin.commandSearch')}
        </Button>
      }
      headerRightExtra={
        <Tooltip title={`${t('nav.privacyQueue')} (${pendingDeletions})`}>
          <Badge count={pendingDeletions} size="small" color="#ef4444">
            <Button
              size="small"
              shape="circle"
              icon={<BellOutlined />}
              onClick={() => setDeletionsDrawerOpen(true)}
              aria-label={t('nav.privacyQueue')}
            />
          </Badge>
        </Tooltip>
      }
    >
      {children}

      {/* Multi-School Management Modal */}
      <Modal
        title={t('admin.manageSchools')}
        open={schoolsModalOpen}
        onCancel={() => setSchoolsModalOpen(false)}
        footer={null}
        width={640}
      >
        <Tabs
          items={[
            {
              key: 'list',
              label: `Campuses (${schools.length})`,
              children: (
                <Space
                  orientation="vertical"
                  size={10}
                  style={{ width: '100%' }}
                >
                  {schools.map((sch) => {
                    const busCount = buses.filter(
                      (b) => b.schoolId === sch.id,
                    ).length;
                    const stuCount = students.filter(
                      (s) => s.schoolId === sch.id,
                    ).length;
                    const isSelected = sch.id === selectedSchoolId;
                    return (
                      <Card
                        key={sch.id}
                        size="small"
                        styles={{ body: { padding: 12 } }}
                      >
                        <Flex
                          justify="space-between"
                          align="center"
                          wrap="wrap"
                          gap={8}
                        >
                          <div>
                            <Space size={6}>
                              <Tag color="geekblue" variant="filled">
                                {sch.code}
                              </Tag>
                              <Text strong>{sch.name}</Text>
                              {isSelected && (
                                <Tag color="success" variant="solid">
                                  ACTIVE
                                </Tag>
                              )}
                            </Space>
                            <div>
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                {sch.address} · {sch.contactPhone}
                              </Text>
                            </div>
                            <Text type="secondary" style={{ fontSize: 11 }}>
                              Depot: {sch.coordinates.lat.toFixed(4)},{' '}
                              {sch.coordinates.lng.toFixed(4)} · {busCount}{' '}
                              buses · {stuCount} students
                            </Text>
                          </div>
                          {!isSelected && (
                            <Button
                              size="small"
                              type="primary"
                              onClick={() => {
                                setSelectedSchoolId(sch.id);
                                setSchoolsModalOpen(false);
                              }}
                            >
                              Switch Campus
                            </Button>
                          )}
                        </Flex>
                      </Card>
                    );
                  })}
                </Space>
              ),
            },
            {
              key: 'add',
              label: (
                <span>
                  <PlusOutlined /> {t('admin.addSchool')}
                </span>
              ),
              children: (
                <Form
                  form={schoolForm}
                  layout="vertical"
                  initialValues={{
                    lat: 12.9279,
                    lng: 77.6271,
                  }}
                >
                  <Flex gap={10}>
                    <Form.Item
                      name="name"
                      label="School / Wing Full Name"
                      style={{ flex: 1 }}
                      rules={[{ required: true, message: 'Enter school name' }]}
                    >
                      <Input placeholder="Vidya Niketan — South Campus" />
                    </Form.Item>
                    <Form.Item
                      name="shortName"
                      label="Short Label"
                      style={{ width: 160 }}
                      rules={[{ required: true, message: 'Enter short label' }]}
                    >
                      <Input placeholder="South Wing" />
                    </Form.Item>
                  </Flex>
                  <Flex gap={10}>
                    <Form.Item
                      name="code"
                      label="Campus Code"
                      style={{ width: 160 }}
                      rules={[{ required: true, message: 'Enter code' }]}
                    >
                      <Input placeholder="VNPS-SOUTH" />
                    </Form.Item>
                    <Form.Item
                      name="contactPhone"
                      label="Transport Desk Phone"
                      style={{ flex: 1 }}
                      rules={[{ required: true, message: 'Enter phone' }]}
                    >
                      <Input placeholder="+91 80 4120 7700" />
                    </Form.Item>
                  </Flex>
                  <Form.Item
                    name="address"
                    label="Address"
                    rules={[{ required: true, message: 'Enter address' }]}
                  >
                    <Input placeholder="JP Nagar 3rd Phase, Bengaluru" />
                  </Form.Item>
                  <Flex gap={10}>
                    <Form.Item
                      name="lat"
                      label="Campus Latitude"
                      style={{ flex: 1 }}
                      rules={[{ required: true }]}
                    >
                      <InputNumber style={{ width: '100%' }} step={0.001} />
                    </Form.Item>
                    <Form.Item
                      name="lng"
                      label="Campus Longitude"
                      style={{ flex: 1 }}
                      rules={[{ required: true }]}
                    >
                      <InputNumber style={{ width: '100%' }} step={0.001} />
                    </Form.Item>
                  </Flex>
                  <Button
                    type="primary"
                    block
                    icon={<PlusOutlined />}
                    onClick={handleCreateSchool}
                  >
                    {t('admin.addSchool')}
                  </Button>
                </Form>
              ),
            },
          ]}
        />
      </Modal>

      <Drawer
        title="Location Access & Telemetry Audit Logs"
        size={760}
        open={logsDrawerOpen}
        onClose={() => setLogsDrawerOpen(false)}
      >
        <Input.Search
          placeholder="Filter audit logs by actor, role, bus, student, or action..."
          allowClear
          value={logSearch}
          onChange={(e) => setLogSearch(e.target.value)}
          style={{ marginBottom: 12 }}
        />
        <Table
          rowKey="id"
          size="small"
          dataSource={filteredAccessLogs}
          columns={accessLogColumns}
          pagination={{ pageSize: 10 }}
        />
      </Drawer>

      <Drawer
        title="Parent Location Deletion Requests"
        size={720}
        open={deletionsDrawerOpen}
        onClose={() => setDeletionsDrawerOpen(false)}
      >
        <AntAlert
          type="info"
          showIcon
          style={{ marginBottom: 14 }}
          title="DPDP Privacy Queue"
          description="Approving a request anonymizes child location access logs and marks the request Purged."
        />
        <Table
          rowKey="id"
          size="small"
          dataSource={schoolDeletions}
          columns={deletionColumns}
          pagination={{ pageSize: 10 }}
        />
      </Drawer>

      <AdminCommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
      />
    </RightSidebarLayout>
  );
});
