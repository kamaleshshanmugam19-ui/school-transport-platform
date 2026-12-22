import {
  CarOutlined,
  DeleteOutlined,
  EditOutlined,
  EnvironmentOutlined,
  PlusOutlined,
  SwapOutlined,
  TeamOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Progress,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../components/AdminLayout';
import { BusCabinSeatMap } from '../components/BusCabinSeatMap';
import { DriverPresenceBadge } from '../components/DriverPresenceBadge';
import { RelativeTime } from '../components/RelativeTime';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { isFirebaseConfigured } from '../lib/firebase';
import {
  upsertBusInFirestore,
  upsertRouteInFirestore,
} from '../services/transportService';
import {
  computeDriverPresence,
  findNextAvailableSeat,
  useT,
  useTransportStore,
} from '../store/useTransportStore';
import type { Driver, Stop, StopKind, Student } from '../types/transport';

const { Title, Text } = Typography;

export function AdminManagement() {
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') || 'drivers';
  const initialSearch = searchParams.get('q') || '';
  const initialBus = searchParams.get('bus') || '';
  const initialAddStudent = searchParams.get('action') === 'add-student';
  return (
    <AdminManagementContent
      key={`${initialTab}|${initialSearch}|${initialBus}|${initialAddStudent}`}
      initialTab={initialTab}
      initialSearch={initialSearch}
      initialRouteBusId={initialBus}
      initialAddStudent={initialAddStudent}
    />
  );
}

function AdminManagementContent({
  initialTab,
  initialSearch,
  initialRouteBusId,
  initialAddStudent,
}: {
  initialTab: string;
  initialSearch: string;
  initialRouteBusId: string;
  initialAddStudent: boolean;
}) {
  const t = useT();
  const { message } = AntdApp.useApp();

  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const allBuses = useTransportStore((s) => s.buses);
  const allDrivers = useTransportStore((s) => s.drivers);
  const allStops = useTransportStore((s) => s.stops);
  const allStudents = useTransportStore((s) => s.students);
  const trips = useTransportStore((s) => s.trips);
  const statusNowMs = useTransportStore(
    (s) => Math.floor(s.nowMs / 5000) * 5000,
  );

  const addDriver = useTransportStore((s) => s.addDriver);
  const updateDriver = useTransportStore((s) => s.updateDriver);
  const toggleDriverAvailability = useTransportStore(
    (s) => s.toggleDriverAvailability,
  );
  const assignDriverToBus = useTransportStore((s) => s.assignDriverToBus);

  const addStudent = useTransportStore((s) => s.addStudent);
  const removeStudent = useTransportStore((s) => s.removeStudent);
  const allocateStudentSeat = useTransportStore((s) => s.allocateStudentSeat);
  const updateBusCapacity = useTransportStore((s) => s.updateBusCapacity);

  const addRouteStop = useTransportStore((s) => s.addRouteStop);
  const updateStopDetails = useTransportStore((s) => s.updateStopDetails);
  const updateBusRouteName = useTransportStore((s) => s.updateBusRouteName);

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? schools[0],
    [schools, selectedSchoolId],
  );
  const buses = useMemo(
    () => allBuses.filter((b) => b.schoolId === activeSchool.id),
    [allBuses, activeSchool.id],
  );
  const drivers = useMemo(
    () => allDrivers.filter((d) => d.schoolId === activeSchool.id),
    [allDrivers, activeSchool.id],
  );
  const stops = useMemo(
    () => allStops.filter((s) => s.schoolId === activeSchool.id),
    [allStops, activeSchool.id],
  );
  const students = useMemo(
    () => allStudents.filter((s) => s.schoolId === activeSchool.id),
    [allStudents, activeSchool.id],
  );

  const [driverModalOpen, setDriverModalOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [driverForm] = Form.useForm();

  const [activeTabKey, setActiveTabKey] = useState(initialTab);
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [studentForm] = Form.useForm();
  const [studentSearch, setStudentSearch] = useState(initialSearch);
  const debouncedStudentSearch = useDebouncedValue(studentSearch, 200);
  const regBusId = Form.useWatch('busId', studentForm) as string | undefined;
  const [regSeatNumber, setRegSeatNumber] = useState<number | null>(null);

  const seatCountByBus = useMemo(() => {
    const map: Record<string, number> = {};
    buses.forEach((b) => {
      map[b.id] = 0;
    });
    students.forEach((st) => {
      map[st.busId] = (map[st.busId] ?? 0) + 1;
    });
    return map;
  }, [buses, students]);

  const stopById = useMemo(() => {
    const map: Record<string, Stop> = {};
    stops.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [stops]);

  const busById = useMemo(() => {
    const map: Record<string, (typeof buses)[number]> = {};
    buses.forEach((b) => {
      map[b.id] = b;
    });
    return map;
  }, [buses]);

  const [seatModalStudent, setSeatModalStudent] = useState<Student | null>(
    null,
  );
  const [targetBusId, setTargetBusId] = useState('');
  const [targetStopId, setTargetStopId] = useState('');
  const [targetSeatNumber, setTargetSeatNumber] = useState<number | null>(null);

  const [selectedRouteBusId, setSelectedRouteBusId] = useState<string>(
    initialRouteBusId,
  );
  const [stopModalOpen, setStopModalOpen] = useState(false);
  const [editingStop, setEditingStop] = useState<Stop | null>(null);
  const [stopForm] = Form.useForm();

  const routeBus = useMemo(
    () => buses.find((b) => b.id === selectedRouteBusId) ?? buses[0] ?? null,
    [buses, selectedRouteBusId],
  );

  const openDriverModal = useCallback(
    (drv?: Driver) => {
      if (drv) {
        setEditingDriver(drv);
        driverForm.setFieldsValue(drv);
      } else {
        setEditingDriver(null);
        driverForm.resetFields();
        driverForm.setFieldsValue({
          licenceStatus: 'valid',
          available: true,
          shiftStatus: 'standby',
        });
      }
      setDriverModalOpen(true);
    },
    [driverForm],
  );

  const handleSaveDriver = async () => {
    try {
      const vals = await driverForm.validateFields();
      if (editingDriver) {
        updateDriver(editingDriver.id, vals);
        if (vals.assignedBusId !== editingDriver.assignedBusId) {
          assignDriverToBus(editingDriver.id, vals.assignedBusId ?? null);
        }
        message.success(`Updated driver ${vals.name}.`);
      } else {
        addDriver({
          ...vals,
          schoolId: activeSchool.id,
          assignedBusId: vals.assignedBusId ?? null,
        });
        message.success(`Added driver ${vals.name}.`);
      }
      setDriverModalOpen(false);
    } catch {
      // validation error
    }
  };

  const handleOpenStudentModal = useCallback(() => {
    if (buses.length === 0) return;
    const firstBus = buses[0];
    const firstStop = stops.find((s) => s.busId === firstBus.id);
    studentForm.resetFields();
    studentForm.setFieldsValue({
      busId: firstBus.id,
      stopId: firstStop?.id,
      guardianRelation: 'Mother',
      pickupLat: activeSchool.coordinates.lat,
      pickupLng: activeSchool.coordinates.lng,
      dropoffLat: firstStop?.coordinates.lat ?? activeSchool.coordinates.lat,
      dropoffLng: firstStop?.coordinates.lng ?? activeSchool.coordinates.lng,
    });
    setRegSeatNumber(
      findNextAvailableSeat(allStudents, firstBus.id, firstBus.capacity),
    );
    setStudentModalOpen(true);
  }, [buses, stops, studentForm, activeSchool, allStudents]);

  const triggeredAddRef = useRef(false);
  useEffect(() => {
    if (initialAddStudent && !triggeredAddRef.current && buses.length > 0) {
      triggeredAddRef.current = true;
      const frameId = window.requestAnimationFrame(() => {
        handleOpenStudentModal();
      });
      return () => window.cancelAnimationFrame(frameId);
    }
    return undefined;
  }, [initialAddStudent, buses.length, handleOpenStudentModal]);

  const handleRegisterStudent = async () => {
    try {
      const vals = await studentForm.validateFields();
      const res = addStudent({
        name: vals.name,
        grade: vals.grade,
        busId: vals.busId,
        stopId: vals.stopId,
        seatNumber: regSeatNumber ?? undefined,
        schoolId: activeSchool.id,
        pickupCoordinates: {
          lat: Number(vals.pickupLat),
          lng: Number(vals.pickupLng),
        },
        dropoffCoordinates: {
          lat: Number(vals.dropoffLat),
          lng: Number(vals.dropoffLng),
        },
        parentName: vals.parentName,
        parentEmail: vals.parentEmail,
        parentPhone: vals.parentPhone,
        guardianRelation: vals.guardianRelation,
      });
      if (res.ok) {
        message.success(`Registered ${vals.name} and assigned bus seat.`);
        setStudentModalOpen(false);
      } else {
        message.error(res.error ?? 'Unable to allocate seat.');
      }
    } catch {
      // validation error
    }
  };

  const openStopModal = useCallback(
    (stop?: Stop) => {
      if (stop) {
        setEditingStop(stop);
        stopForm.setFieldsValue({
          name: stop.name,
          landmark: stop.landmark,
          stopKind: stop.stopKind,
          scheduledTime: stop.scheduledTime,
          sequence: stop.sequence,
          lat: stop.coordinates.lat,
          lng: stop.coordinates.lng,
        });
      } else {
        setEditingStop(null);
        stopForm.resetFields();
        stopForm.setFieldsValue({
          stopKind: 'dropoff',
          scheduledTime: '03:45 PM',
          lat: activeSchool.coordinates.lat + 0.004,
          lng: activeSchool.coordinates.lng + 0.006,
        });
      }
      setStopModalOpen(true);
    },
    [stopForm, activeSchool.coordinates.lat, activeSchool.coordinates.lng],
  );

  const handleSaveStop = async () => {
    if (!routeBus) return;
    try {
      const vals = await stopForm.validateFields();
      if (editingStop) {
        updateStopDetails(editingStop.id, {
          name: vals.name,
          landmark: vals.landmark,
          stopKind: vals.stopKind as StopKind,
          scheduledTime: vals.scheduledTime,
          sequence: Number(vals.sequence),
        });
        message.success(`Updated stop ${vals.name}.`);
      } else {
        addRouteStop({
          busId: routeBus.id,
          name: vals.name,
          landmark: vals.landmark,
          stopKind: vals.stopKind as StopKind,
          scheduledTime: vals.scheduledTime,
          coordinates: { lat: Number(vals.lat), lng: Number(vals.lng) },
        });
        message.success(`Added stop ${vals.name} to route.`);
      }
      if (isFirebaseConfigured) {
        const latestStops = useTransportStore
          .getState()
          .stops.filter((s) => s.busId === routeBus.id)
          .sort((a, b) => a.sequence - b.sequence);
        void upsertRouteInFirestore({
          id: routeBus.id,
          busId: routeBus.id,
          schoolId: routeBus.schoolId,
          routeName: routeBus.routeName,
          stops: latestStops,
        }).catch(() => {});
      }
      setStopModalOpen(false);
    } catch {
      // validation
    }
  };

  const regBusObj = buses.find((b) => b.id === (regBusId ?? buses[0]?.id));
  const regBusAssigned = regBusObj ? (seatCountByBus[regBusObj.id] ?? 0) : 0;
  const regBusFull = regBusObj ? regBusAssigned >= regBusObj.capacity : false;

  const targetBusObj = buses.find((b) => b.id === targetBusId);
  const targetBusAssigned = targetBusObj
    ? (seatCountByBus[targetBusObj.id] ?? 0)
    : 0;
  const targetRemainingSeats = targetBusObj
    ? Math.max(0, targetBusObj.capacity - targetBusAssigned)
    : 0;
  const isTargetBusFull =
    seatModalStudent &&
    targetBusObj &&
    seatModalStudent.busId !== targetBusObj.id &&
    targetRemainingSeats === 0;

  const driverColumns = useMemo<ColumnsType<Driver>>(
    () => [
      {
        title: t('role.driver'),
        key: 'name',
        render: (_, rec) => (
          <div>
            <Text strong>{rec.name}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {rec.email}
              </Text>
            </div>
          </div>
        ),
      },
      {
        title: 'Phone',
        dataIndex: 'phone',
        key: 'phone',
      },
      {
        title: 'Licence & Status',
        key: 'licence',
        render: (_, rec) => (
          <div>
            <Text style={{ fontSize: 12 }}>{rec.licenceId}</Text>
            <div>
              <Tag
                color={
                  rec.licenceStatus === 'valid'
                    ? 'success'
                    : rec.licenceStatus === 'expiring_soon'
                      ? 'warning'
                      : 'error'
                }
                variant="filled"
                style={{ fontSize: 10 }}
              >
                {rec.licenceStatus.replace('_', ' ').toUpperCase()} · Exp{' '}
                {rec.licenceExpiry}
              </Tag>
            </div>
          </div>
        ),
      },
      {
        title: 'Assigned Bus',
        key: 'bus',
        render: (_, rec) => (
          <Select
            size="small"
            style={{ width: 150 }}
            value={rec.assignedBusId ?? ''}
            onChange={(val) => {
              assignDriverToBus(rec.id, val || null);
              message.success(`Updated bus assignment for ${rec.name}`);
            }}
            options={[
              { value: '', label: 'Unassigned' },
              ...buses.map((b) => ({
                value: b.id,
                label: `${b.code} (${b.routeName.split(' ')[0]})`,
              })),
            ]}
          />
        ),
      },
      {
        title: 'Connectivity',
        key: 'connectivity',
        render: (_, rec) => {
          const linkedBus = rec.assignedBusId
            ? busById[rec.assignedBusId]
            : undefined;
          const trip = linkedBus ? trips[linkedBus.id] : undefined;
          const lastSeenAt = linkedBus ? linkedBus.lastSeenAt : rec.lastSeenAt;
          const rawStatus = linkedBus
            ? linkedBus.driverStatus
            : rec.driverStatus;
          const presence = computeDriverPresence(
            rawStatus,
            lastSeenAt,
            trip?.status,
            statusNowMs,
          );
          return (
            <Space orientation="vertical" size={2}>
              <DriverPresenceBadge status={presence} compact />
              <Text type="secondary" style={{ fontSize: 11 }}>
                {presence === 'offline' ? (
                  'Offline'
                ) : (
                  <RelativeTime timestamp={lastSeenAt} />
                )}
              </Text>
            </Space>
          );
        },
      },
      {
        title: 'Available',
        key: 'available',
        render: (_, rec) => (
          <Space size={8}>
            <Switch
              size="small"
              checked={rec.available}
              onChange={() => toggleDriverAvailability(rec.id)}
            />
            <Tag
              color={rec.available ? 'blue' : 'default'}
              variant="filled"
              style={{ fontSize: 10 }}
            >
              {rec.available ? t('common.active') : 'OFF'}
            </Tag>
          </Space>
        ),
      },
      {
        title: t('common.edit'),
        key: 'edit',
        render: (_, rec) => (
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => openDriverModal(rec)}
          >
            {t('common.edit')}
          </Button>
        ),
      },
    ],
    [
      t,
      buses,
      busById,
      trips,
      statusNowMs,
      assignDriverToBus,
      toggleDriverAvailability,
      openDriverModal,
      message,
    ],
  );

  const filteredStudents = useMemo(() => {
    const q = debouncedStudentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.parentName.toLowerCase().includes(q) ||
        s.grade.toLowerCase().includes(q),
    );
  }, [students, debouncedStudentSearch]);

  const studentColumns = useMemo<ColumnsType<Student>>(
    () => [
      {
        title: 'Student',
        key: 'name',
        render: (_, rec) => (
          <div>
            <Text strong>{rec.name}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {rec.grade} · {rec.parentName} ({rec.parentPhone})
              </Text>
            </div>
          </div>
        ),
      },
      {
        title: 'Assigned Bus',
        key: 'bus',
        render: (_, rec) => {
          const bus = busById[rec.busId];
          const used = bus ? (seatCountByBus[bus.id] ?? 0) : 0;
          return (
            <Space size={6} wrap>
              <Tag color="blue" variant="filled">
                {bus?.code ?? rec.busId}
              </Tag>
              <Tag color="gold" variant="filled">
                Seat #{rec.seatNumber ?? '—'}
              </Tag>
              {rec.leaveRequest?.isAbsentToday && (
                <Tag color="warning" variant="filled">
                  {t('leave.skippedByParent')}
                </Tag>
              )}
              <Text type="secondary" style={{ fontSize: 11 }}>
                {used}/{bus?.capacity ?? 0}
              </Text>
            </Space>
          );
        },
      },
      {
        title: 'Stop & Coordinates',
        key: 'coords',
        render: (_, rec) => {
          const stop = stopById[rec.stopId];
          return (
            <div>
              <Text strong style={{ fontSize: 12 }}>
                {stop?.name ?? '—'}
              </Text>
              <div>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  Drop: {rec.dropoffCoordinates.lat.toFixed(4)},{' '}
                  {rec.dropoffCoordinates.lng.toFixed(4)}
                </Text>
              </div>
            </div>
          );
        },
      },
      {
        title: 'Actions',
        key: 'actions',
        render: (_, rec) => (
          <Space size={6}>
            <Button
              size="small"
              icon={<SwapOutlined />}
              onClick={() => {
                setSeatModalStudent(rec);
                setTargetBusId(rec.busId);
                setTargetStopId(rec.stopId);
                const curBus = busById[rec.busId];
                setTargetSeatNumber(
                  rec.seatNumber ??
                    (curBus
                      ? findNextAvailableSeat(
                          allStudents,
                          rec.busId,
                          curBus.capacity,
                          rec.id,
                        )
                      : null),
                );
              }}
            >
              Reallocate
            </Button>
            <Popconfirm
              title={`Remove ${rec.name}?`}
              onConfirm={() => {
                removeStudent(rec.id);
                message.success(`Removed ${rec.name}.`);
              }}
            >
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          </Space>
        ),
      },
    ],
    [busById, seatCountByBus, stopById, removeStudent, message, allStudents, t],
  );

  const routeStops = useMemo(
    () =>
      routeBus
        ? stops
            .filter((s) => s.busId === routeBus.id)
            .sort((a, b) => a.sequence - b.sequence)
        : [],
    [stops, routeBus],
  );

  const stopColumns = useMemo<ColumnsType<Stop>>(
    () => [
      {
        title: 'Seq',
        dataIndex: 'sequence',
        key: 'sequence',
        width: 65,
        render: (seq: number) => (
          <Tag color="blue" variant="filled">
            #{seq}
          </Tag>
        ),
      },
      {
        title: 'Stop & Landmark',
        key: 'name',
        render: (_, rec) => (
          <div>
            <Text strong>{rec.name}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {rec.landmark}
              </Text>
            </div>
          </div>
        ),
      },
      {
        title: 'Kind',
        dataIndex: 'stopKind',
        key: 'stopKind',
        width: 100,
        render: (kind: StopKind) => (
          <Tag color={kind === 'pickup' ? 'cyan' : 'purple'} variant="filled">
            {kind.toUpperCase()}
          </Tag>
        ),
      },
      {
        title: 'Scheduled Arrival',
        dataIndex: 'scheduledTime',
        key: 'scheduledTime',
        width: 130,
      },
      {
        title: 'Coordinates',
        key: 'coords',
        render: (_, rec) => (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {rec.coordinates.lat.toFixed(4)}, {rec.coordinates.lng.toFixed(4)}
          </Text>
        ),
      },
      {
        title: t('common.edit'),
        key: 'edit',
        width: 90,
        render: (_, rec) => (
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => openStopModal(rec)}
          >
            {t('common.edit')}
          </Button>
        ),
      },
    ],
    [t, openStopModal],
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
            <Title level={4} style={{ margin: 0 }}>
              {t('nav.fleetStudentsRoutes')}
            </Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              {activeSchool.name} · {buses.length} buses · {drivers.length}{' '}
              drivers · {students.length} students
            </Text>
          </div>
        </Flex>

        <Card variant="borderless" className="elevated-card">
          <Tabs
            activeKey={activeTabKey}
            onChange={setActiveTabKey}
            items={[
              {
                key: 'drivers',
                label: (
                  <span>
                    <CarOutlined /> Drivers ({drivers.length})
                  </span>
                ),
                children: (
                  <Space
                    orientation="vertical"
                    size={12}
                    style={{ width: '100%' }}
                  >
                    <Flex justify="flex-end">
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => openDriverModal()}
                      >
                        Add Driver
                      </Button>
                    </Flex>
                    <Table
                      rowKey="id"
                      size="small"
                      dataSource={drivers}
                      columns={driverColumns}
                      pagination={{ pageSize: 10 }}
                    />
                  </Space>
                ),
              },
              {
                key: 'students',
                label: (
                  <span>
                    <TeamOutlined /> Students &amp; Seat Allocation (
                    {students.length})
                  </span>
                ),
                children: (
                  <Space
                    orientation="vertical"
                    size={14}
                    style={{ width: '100%' }}
                  >
                    <Row gutter={[12, 12]}>
                      {buses.map((b) => {
                        const used = seatCountByBus[b.id] ?? 0;
                        const pct = Math.min(
                          100,
                          Math.round((used / Math.max(1, b.capacity)) * 100),
                        );
                        return (
                          <Col xs={24} sm={12} md={8} lg={4} xl={4} key={b.id}>
                            <Card
                              size="small"
                              styles={{ body: { padding: 10 } }}
                            >
                              <Flex justify="space-between" align="center">
                                <Text strong style={{ fontSize: 12 }}>
                                  {b.code}
                                </Text>
                                <Tag
                                  color={pct >= 100 ? 'error' : 'blue'}
                                  variant="filled"
                                  style={{ marginInlineEnd: 0, fontSize: 10 }}
                                >
                                  {used}/{b.capacity}
                                </Tag>
                              </Flex>
                              <Progress
                                percent={pct}
                                size="small"
                                showInfo={false}
                                strokeColor={
                                  pct >= 100 ? '#dc2626' : '#1677ff'
                                }
                              />
                              <Flex
                                justify="space-between"
                                align="center"
                                style={{ marginTop: 4 }}
                              >
                                <Text
                                  type="secondary"
                                  style={{ fontSize: 10 }}
                                >
                                  Cap:
                                </Text>
                                <InputNumber
                                  size="small"
                                  min={used}
                                  max={60}
                                  value={b.capacity}
                                  style={{ width: 70 }}
                                  onChange={(val) => {
                                    if (typeof val === 'number') {
                                      const res = updateBusCapacity(b.id, val);
                                      if (!res.ok) {
                                        message.error(res.error);
                                      } else if (isFirebaseConfigured) {
                                        void upsertBusInFirestore({
                                          id: b.id,
                                          capacity: val,
                                        }).catch(() => {});
                                      }
                                    }
                                  }}
                                />
                              </Flex>
                            </Card>
                          </Col>
                        );
                      })}
                    </Row>

                    <Flex
                      justify="space-between"
                      align="center"
                      wrap="wrap"
                      gap={8}
                    >
                      <Space size={8} wrap>
                        <Input.Search
                          placeholder="Search student, parent, or grade..."
                          allowClear
                          style={{ width: 290 }}
                          value={studentSearch}
                          onChange={(e) => setStudentSearch(e.target.value)}
                        />
                        <Tag color="warning" variant="filled">
                          {t('admin.skippedToday')}:{' '}
                          {
                            students.filter(
                              (s) => s.leaveRequest?.isAbsentToday,
                            ).length
                          }
                        </Tag>
                      </Space>
                      <Button
                        type="primary"
                        icon={<UserAddOutlined />}
                        disabled={buses.length === 0}
                        onClick={handleOpenStudentModal}
                      >
                        Register Student &amp; Allocate Seat
                      </Button>
                    </Flex>

                    <Table
                      rowKey="id"
                      size="small"
                      dataSource={filteredStudents}
                      columns={studentColumns}
                      pagination={{ pageSize: 10 }}
                    />
                  </Space>
                ),
              },
              {
                key: 'routes',
                label: (
                  <span>
                    <EnvironmentOutlined /> Route &amp; Stop Management
                  </span>
                ),
                children: routeBus ? (
                  <Space
                    orientation="vertical"
                    size={12}
                    style={{ width: '100%' }}
                  >
                    <Flex
                      justify="space-between"
                      align="center"
                      wrap="wrap"
                      gap={10}
                    >
                      <Space wrap>
                        <Select
                          style={{ minWidth: 260 }}
                          value={routeBus.id}
                          onChange={setSelectedRouteBusId}
                          options={buses.map((b) => ({
                            value: b.id,
                            label: `${b.code} · ${b.routeName}`,
                          }))}
                        />
                        <Input
                          style={{ width: 240 }}
                          value={routeBus.routeName}
                          onChange={(e) => {
                            const nextName = e.target.value;
                            updateBusRouteName(routeBus.id, nextName);
                            if (isFirebaseConfigured) {
                              void upsertRouteInFirestore({
                                id: routeBus.id,
                                busId: routeBus.id,
                                schoolId: routeBus.schoolId,
                                routeName: nextName,
                                stops: routeStops,
                              }).catch(() => {});
                            }
                          }}
                          placeholder="Route Name"
                        />
                      </Space>
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => openStopModal()}
                      >
                        Add Scheduled Stop
                      </Button>
                    </Flex>

                    <Table
                      rowKey="id"
                      size="small"
                      dataSource={routeStops}
                      columns={stopColumns}
                      pagination={{ pageSize: 10 }}
                    />
                  </Space>
                ) : (
                  <Empty description="No routes in this campus yet" />
                ),
              },
            ]}
          />
        </Card>

        <Modal
          title={editingDriver ? 'Edit Driver' : 'Add New Driver'}
          open={driverModalOpen}
          onCancel={() => setDriverModalOpen(false)}
          onOk={handleSaveDriver}
          okText={t('common.save')}
        >
          <Form form={driverForm} layout="vertical">
            <Form.Item
              name="name"
              label="Full Name"
              rules={[{ required: true, message: 'Enter driver name' }]}
            >
              <Input placeholder="e.g., Ramesh Gowda" />
            </Form.Item>
            <Form.Item
              name="phone"
              label="Phone Number"
              rules={[{ required: true, message: 'Enter phone number' }]}
            >
              <Input placeholder="+91 98450 00000" />
            </Form.Item>
            <Form.Item
              name="email"
              label="Email"
              rules={[{ required: true, message: 'Enter email' }]}
            >
              <Input placeholder="driver@vidyaniketan.edu.in" />
            </Form.Item>
            <Flex gap={10}>
              <Form.Item
                name="licenceId"
                label="Licence ID"
                style={{ flex: 1 }}
                rules={[{ required: true, message: 'Enter licence ID' }]}
              >
                <Input placeholder="KA03-2020-001234" />
              </Form.Item>
              <Form.Item
                name="licenceStatus"
                label="Licence Status"
                style={{ width: 150 }}
              >
                <Select
                  options={[
                    { value: 'valid', label: 'Valid' },
                    { value: 'expiring_soon', label: 'Expiring Soon' },
                    { value: 'suspended', label: 'Suspended' },
                  ]}
                />
              </Form.Item>
            </Flex>
            <Form.Item
              name="licenceExpiry"
              label="Licence Expiry"
              rules={[{ required: true, message: 'Enter expiry date' }]}
            >
              <Input placeholder="2029-12-31" />
            </Form.Item>
            <Form.Item name="assignedBusId" label="Assign to Bus">
              <Select
                allowClear
                placeholder="Select bus (optional)"
                options={buses.map((b) => ({
                  value: b.id,
                  label: `${b.code} · ${b.routeName}`,
                }))}
              />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="Register Student & Allocate Bus Seat"
          open={studentModalOpen}
          onCancel={() => setStudentModalOpen(false)}
          onOk={handleRegisterStudent}
          okText="Register & Allocate Seat"
          okButtonProps={{ disabled: regBusFull }}
          width={640}
        >
          <Form form={studentForm} layout="vertical">
            <Flex gap={10}>
              <Form.Item
                name="name"
                label="Student Name"
                style={{ flex: 1 }}
                rules={[{ required: true, message: 'Enter student name' }]}
              >
                <Input placeholder="e.g., Arjun Deshpande" />
              </Form.Item>
              <Form.Item
                name="grade"
                label="Grade / Section"
                style={{ width: 160 }}
                rules={[{ required: true, message: 'Enter grade' }]}
              >
                <Input placeholder="Grade 5-B" />
              </Form.Item>
            </Flex>

            <Form.Item
              name="busId"
              label="Assign Bus (Hard Capacity Enforced)"
              rules={[{ required: true }]}
            >
              <Select
                onChange={(val) => {
                  const firstStop = stops.find((s) => s.busId === val);
                  if (firstStop) {
                    studentForm.setFieldsValue({
                      stopId: firstStop.id,
                      dropoffLat: firstStop.coordinates.lat,
                      dropoffLng: firstStop.coordinates.lng,
                    });
                  }
                  const nextBusObj = busById[val];
                  setRegSeatNumber(
                    nextBusObj
                      ? findNextAvailableSeat(
                          allStudents,
                          val,
                          nextBusObj.capacity,
                        )
                      : null,
                  );
                }}
                options={buses.map((b) => {
                  const used = seatCountByBus[b.id] ?? 0;
                  const rem = Math.max(0, b.capacity - used);
                  return {
                    value: b.id,
                    label: `${b.code} (${used}/${b.capacity} seats · ${rem} free)`,
                  };
                })}
              />
            </Form.Item>

            {regBusObj && (
              <Space
                orientation="vertical"
                size={10}
                style={{ width: '100%', marginBottom: 12 }}
              >
                <Alert
                  type={regBusFull ? 'error' : 'info'}
                  showIcon
                  title={
                    regBusFull
                      ? `Hard Capacity Limit Reached: ${regBusObj.code} has ${regBusAssigned}/${regBusObj.capacity} seats occupied.`
                      : `${regBusObj.code}: ${regBusObj.capacity - regBusAssigned} seats remaining (${regBusAssigned}/${regBusObj.capacity})${regSeatNumber ? ` · Selected Seat #${regSeatNumber}` : ''}`
                  }
                />
                <BusCabinSeatMap
                  bus={regBusObj}
                  students={allStudents}
                  stops={stops}
                  selectedSeatNumber={regSeatNumber}
                  onSelectSeat={setRegSeatNumber}
                />
              </Space>
            )}

            <Form.Item name="stopId" label="Stop" rules={[{ required: true }]}>
              <Select
                onChange={(sid) => {
                  const stop = stops.find((s) => s.id === sid);
                  if (stop) {
                    studentForm.setFieldsValue({
                      dropoffLat: stop.coordinates.lat,
                      dropoffLng: stop.coordinates.lng,
                    });
                  }
                }}
                options={stops
                  .filter((s) => s.busId === (regBusId ?? buses[0]?.id))
                  .map((s) => ({
                    value: s.id,
                    label: `#${s.sequence} ${s.name} (${s.scheduledTime})`,
                  }))}
              />
            </Form.Item>

            <Flex gap={10}>
              <Form.Item
                name="pickupLat"
                label="Pickup Lat"
                style={{ flex: 1 }}
                rules={[{ required: true }]}
              >
                <InputNumber style={{ width: '100%' }} step={0.001} />
              </Form.Item>
              <Form.Item
                name="pickupLng"
                label="Pickup Lng"
                style={{ flex: 1 }}
                rules={[{ required: true }]}
              >
                <InputNumber style={{ width: '100%' }} step={0.001} />
              </Form.Item>
              <Form.Item
                name="dropoffLat"
                label="Drop-off Lat"
                style={{ flex: 1 }}
                rules={[{ required: true }]}
              >
                <InputNumber style={{ width: '100%' }} step={0.001} />
              </Form.Item>
              <Form.Item
                name="dropoffLng"
                label="Drop-off Lng"
                style={{ flex: 1 }}
                rules={[{ required: true }]}
              >
                <InputNumber style={{ width: '100%' }} step={0.001} />
              </Form.Item>
            </Flex>

            <Flex gap={10}>
              <Form.Item
                name="parentName"
                label="Parent Name"
                style={{ flex: 1 }}
                rules={[{ required: true, message: 'Enter parent name' }]}
              >
                <Input placeholder="Kavita Deshpande" />
              </Form.Item>
              <Form.Item
                name="parentEmail"
                label="Parent Email"
                style={{ flex: 1 }}
                rules={[{ required: true, message: 'Enter parent email' }]}
              >
                <Input placeholder="kavita@gmail.com" />
              </Form.Item>
            </Flex>

            <Flex gap={10}>
              <Form.Item
                name="parentPhone"
                label="Parent Phone"
                style={{ flex: 1 }}
                rules={[{ required: true, message: 'Enter phone number' }]}
              >
                <Input placeholder="+91 98800 00000" />
              </Form.Item>
              <Form.Item
                name="guardianRelation"
                label="Relation"
                style={{ width: 150 }}
              >
                <Select
                  options={[
                    { value: 'Mother', label: 'Mother' },
                    { value: 'Father', label: 'Father' },
                    { value: 'Guardian', label: 'Guardian' },
                  ]}
                />
              </Form.Item>
            </Flex>
          </Form>
        </Modal>

        <Modal
          title={`Reallocate Seat · ${seatModalStudent?.name ?? ''}`}
          open={Boolean(seatModalStudent)}
          onCancel={() => setSeatModalStudent(null)}
          okText="Confirm Allocation"
          width={620}
          okButtonProps={{ disabled: Boolean(isTargetBusFull) }}
          onOk={() => {
            if (!seatModalStudent) return;
            const res = allocateStudentSeat(
              seatModalStudent.id,
              targetBusId,
              targetStopId,
              targetSeatNumber ?? undefined,
            );
            if (res.ok) {
              message.success(
                `Allocated Seat #${targetSeatNumber ?? 'auto'} on ${targetBusObj?.code ?? targetBusId} for ${seatModalStudent.name}.`,
              );
              setSeatModalStudent(null);
            } else {
              message.error(res.error);
            }
          }}
        >
          {seatModalStudent && (
            <Space orientation="vertical" size={12} style={{ width: '100%' }}>
              <Select
                style={{ width: '100%' }}
                value={targetBusId}
                onChange={(nextBus) => {
                  setTargetBusId(nextBus);
                  const first = stops.find((s) => s.busId === nextBus);
                  if (first) setTargetStopId(first.id);
                  const nextObj = busById[nextBus];
                  setTargetSeatNumber(
                    nextObj
                      ? findNextAvailableSeat(
                          allStudents,
                          nextBus,
                          nextObj.capacity,
                          seatModalStudent.id,
                        )
                      : null,
                  );
                }}
                options={buses.map((b) => {
                  const used = seatCountByBus[b.id] ?? 0;
                  return {
                    value: b.id,
                    label: `${b.code} (${used}/${b.capacity} seats · ${Math.max(0, b.capacity - used)} left)`,
                  };
                })}
              />
              {targetBusObj && (
                <>
                  <Alert
                    type={isTargetBusFull ? 'error' : 'info'}
                    showIcon
                    title={
                      isTargetBusFull
                        ? `${targetBusObj.code} is FULL (${targetBusAssigned}/${targetBusObj.capacity})`
                        : `${targetBusObj.code}: ${targetRemainingSeats} seats available · Selected Seat #${targetSeatNumber ?? 'auto'}`
                    }
                  />
                  <BusCabinSeatMap
                    bus={targetBusObj}
                    students={allStudents}
                    stops={stops}
                    selectedSeatNumber={targetSeatNumber}
                    excludeStudentId={seatModalStudent.id}
                    onSelectSeat={setTargetSeatNumber}
                  />
                </>
              )}
              <Select
                style={{ width: '100%' }}
                value={targetStopId}
                onChange={setTargetStopId}
                options={stops
                  .filter((s) => s.busId === targetBusId)
                  .map((s) => ({
                    value: s.id,
                    label: `#${s.sequence} ${s.name} (${s.scheduledTime})`,
                  }))}
              />
            </Space>
          )}
        </Modal>

        <Modal
          title={editingStop ? 'Edit Route Stop' : 'Add Route Stop'}
          open={stopModalOpen}
          onCancel={() => setStopModalOpen(false)}
          onOk={handleSaveStop}
          okText={t('common.save')}
        >
          <Form form={stopForm} layout="vertical">
            <Form.Item
              name="name"
              label="Stop Name"
              rules={[{ required: true, message: 'Enter stop name' }]}
            >
              <Input placeholder="e.g., Domlur Flyover Gate" />
            </Form.Item>
            <Form.Item
              name="landmark"
              label="Landmark"
              rules={[{ required: true, message: 'Enter landmark' }]}
            >
              <Input placeholder="Opp. EGL Gate" />
            </Form.Item>
            <Flex gap={10}>
              <Form.Item name="stopKind" label="Type" style={{ flex: 1 }}>
                <Select
                  options={[
                    { value: 'pickup', label: 'Pickup' },
                    { value: 'dropoff', label: 'Drop-off' },
                  ]}
                />
              </Form.Item>
              <Form.Item
                name="scheduledTime"
                label="Scheduled Time"
                style={{ flex: 1 }}
                rules={[{ required: true }]}
              >
                <Input placeholder="03:45 PM" />
              </Form.Item>
              {editingStop && (
                <Form.Item
                  name="sequence"
                  label="Seq"
                  style={{ width: 90 }}
                  rules={[{ required: true }]}
                >
                  <InputNumber min={1} max={20} style={{ width: '100%' }} />
                </Form.Item>
              )}
            </Flex>
            {!editingStop && (
              <Flex gap={10}>
                <Form.Item
                  name="lat"
                  label="Latitude"
                  style={{ flex: 1 }}
                  rules={[{ required: true }]}
                >
                  <InputNumber style={{ width: '100%' }} step={0.001} />
                </Form.Item>
                <Form.Item
                  name="lng"
                  label="Longitude"
                  style={{ flex: 1 }}
                  rules={[{ required: true }]}
                >
                  <InputNumber style={{ width: '100%' }} step={0.001} />
                </Form.Item>
              </Flex>
            )}
          </Form>
        </Modal>
      </div>
    </AdminLayout>
  );
}
