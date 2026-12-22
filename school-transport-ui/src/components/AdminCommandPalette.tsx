import {
  CarOutlined,
  CompassOutlined,
  FileTextOutlined,
  SearchOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Empty, Input, Modal, Space, Tag, Typography } from 'antd';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useT, useTransportStore } from '../store/useTransportStore';

const { Text } = Typography;

type PaletteCategory = 'Bus' | 'Student' | 'Driver' | 'Route / Stop' | 'Receipt';

interface CommandSearchItem {
  id: string;
  category: PaletteCategory;
  title: string;
  subtitle: string;
  tagText: string;
  tagColor: string;
  searchBlob: string;
  onSelect: () => void;
}

interface AdminCommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export const AdminCommandPalette = memo(function AdminCommandPalette({
  open,
  onClose,
}: AdminCommandPaletteProps) {
  const t = useT();
  const navigate = useNavigate();

  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const buses = useTransportStore((s) => s.buses);
  const students = useTransportStore((s) => s.students);
  const drivers = useTransportStore((s) => s.drivers);
  const stops = useTransportStore((s) => s.stops);
  const payments = useTransportStore((s) => s.payments);

  const setSelectedAdminBus = useTransportStore((s) => s.setSelectedAdminBus);
  const setSelectedSchoolId = useTransportStore((s) => s.setSelectedSchoolId);

  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 120);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const inputEl = inputWrapperRef.current?.querySelector('input');
      inputEl?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  const schoolNameById = useMemo(() => {
    const map: Record<string, string> = {};
    schools.forEach((s) => {
      map[s.id] = s.shortName;
    });
    return map;
  }, [schools]);

  const busCodeById = useMemo(() => {
    const map: Record<string, string> = {};
    buses.forEach((b) => {
      map[b.id] = b.code;
    });
    return map;
  }, [buses]);

  const allItems = useMemo<CommandSearchItem[]>(() => {
    const items: CommandSearchItem[] = [];

    const switchCampusIfNeeded = (schoolId: string) => {
      if (schoolId !== selectedSchoolId) {
        setSelectedSchoolId(schoolId);
      }
    };

    buses.forEach((b) => {
      items.push({
        id: `bus-${b.id}`,
        category: 'Bus',
        title: `${b.code} · ${b.routeName}`,
        subtitle: `${b.plateNumber} · Driver: ${b.driverName} (${schoolNameById[b.schoolId] ?? ''})`,
        tagText: `${b.speedKmh} km/h`,
        tagColor: b.speedKmh > 40 ? 'error' : 'blue',
        searchBlob: `${b.code} ${b.routeName} ${b.plateNumber} ${b.driverName}`.toLowerCase(),
        onSelect: () => {
          switchCampusIfNeeded(b.schoolId);
          setSelectedAdminBus(b.id);
          navigate('/admin/control-tower');
        },
      });
    });

    students.forEach((s) => {
      const bCode = busCodeById[s.busId] ?? s.busId;
      items.push({
        id: `stu-${s.id}`,
        category: 'Student',
        title: `${s.name} (${s.grade})`,
        subtitle: `Bus ${bCode} · Seat #${s.seatNumber ?? '—'} · Parent: ${s.parentName}`,
        tagText: s.leaveRequest?.isAbsentToday ? 'Skipped Today' : bCode,
        tagColor: s.leaveRequest?.isAbsentToday ? 'warning' : 'cyan',
        searchBlob: `${s.name} ${s.grade} ${s.parentName} ${bCode} seat ${s.seatNumber ?? ''}`.toLowerCase(),
        onSelect: () => {
          switchCampusIfNeeded(s.schoolId);
          navigate(
            `/admin/fleet?tab=students&q=${encodeURIComponent(s.name)}`,
          );
        },
      });
    });

    drivers.forEach((d) => {
      items.push({
        id: `drv-${d.id}`,
        category: 'Driver',
        title: d.name,
        subtitle: `${d.licenceId} · ${d.phone} (${schoolNameById[d.schoolId] ?? ''})`,
        tagText: d.driverStatus.toUpperCase(),
        tagColor: d.driverStatus === 'active' ? 'success' : 'default',
        searchBlob: `${d.name} ${d.licenceId} ${d.phone} ${d.email}`.toLowerCase(),
        onSelect: () => {
          switchCampusIfNeeded(d.schoolId);
          navigate('/admin/fleet?tab=drivers');
        },
      });
    });

    stops.forEach((st) => {
      const bCode = busCodeById[st.busId] ?? st.busId;
      items.push({
        id: `stop-${st.id}`,
        category: 'Route / Stop',
        title: `${st.name} (${bCode})`,
        subtitle: `#${st.sequence} · ${st.landmark} · ${st.scheduledTime}`,
        tagText: st.stopKind.toUpperCase(),
        tagColor: st.stopKind === 'pickup' ? 'geekblue' : 'purple',
        searchBlob: `${st.name} ${st.landmark} ${bCode} ${st.scheduledTime}`.toLowerCase(),
        onSelect: () => {
          switchCampusIfNeeded(st.schoolId);
          navigate(
            `/admin/fleet?tab=routes&bus=${encodeURIComponent(st.busId)}`,
          );
        },
      });
    });

    payments.forEach((p) => {
      items.push({
        id: `pay-${p.id}`,
        category: 'Receipt',
        title: `${p.receiptId} · ${p.studentName}`,
        subtitle: `₹${p.amountInr.toLocaleString('en-IN')} (${p.billingPeriod}) · ${p.transactionId}`,
        tagText: p.status.toUpperCase(),
        tagColor:
          p.status === 'paid'
            ? 'success'
            : p.status === 'pending'
              ? 'gold'
              : 'error',
        searchBlob: `${p.receiptId} ${p.transactionId} ${p.studentName} ${p.parentName} ${p.busCode}`.toLowerCase(),
        onSelect: () => {
          switchCampusIfNeeded(p.schoolId);
          navigate(
            `/admin/payments?q=${encodeURIComponent(p.receiptId)}`,
          );
        },
      });
    });

    return items;
  }, [
    buses,
    students,
    drivers,
    stops,
    payments,
    selectedSchoolId,
    schoolNameById,
    busCodeById,
    setSelectedSchoolId,
    setSelectedAdminBus,
    navigate,
  ]);

  const filteredItems = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return allItems.slice(0, 12);
    return allItems.filter((item) => item.searchBlob.includes(q)).slice(0, 20);
  }, [allItems, debouncedQuery]);

  const boundedActiveIndex =
    filteredItems.length === 0
      ? 0
      : Math.min(activeIndex, filteredItems.length - 1);

  const handleCloseReset = () => {
    setQuery('');
    setActiveIndex(0);
    onClose();
  };

  const handlePick = (item: CommandSearchItem) => {
    handleCloseReset();
    item.onSelect();
  };

  const categoryIcon = (cat: PaletteCategory) => {
    switch (cat) {
      case 'Bus':
        return <CarOutlined style={{ color: '#2563eb' }} />;
      case 'Student':
        return <TeamOutlined style={{ color: '#0d9488' }} />;
      case 'Driver':
        return <UserOutlined style={{ color: '#7c3aed' }} />;
      case 'Route / Stop':
        return <CompassOutlined style={{ color: '#d97706' }} />;
      case 'Receipt':
        return <FileTextOutlined style={{ color: '#16a34a' }} />;
    }
  };

  return (
    <Modal
      open={open}
      onCancel={handleCloseReset}
      footer={null}
      width={620}
      title={null}
      styles={{ body: { padding: 14 } }}
    >
      <div
        ref={inputWrapperRef}
        onKeyDown={(e) => {
          if (filteredItems.length === 0) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((prev) => (prev + 1) % filteredItems.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex(
              (prev) =>
                (prev - 1 + filteredItems.length) % filteredItems.length,
            );
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const chosen = filteredItems[boundedActiveIndex];
            if (chosen) handlePick(chosen);
          }
        }}
      >
        <Input
          size="large"
          allowClear
          prefix={<SearchOutlined />}
          suffix={
            <Tag variant="filled" style={{ marginInlineEnd: 0, fontSize: 10 }}>
              ESC
            </Tag>
          }
          placeholder={t('admin.commandPlaceholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
        />
      </div>

      <div className="command-palette-results" style={{ marginTop: 12 }}>
        {filteredItems.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No matching bus, student, driver, stop, or receipt"
          />
        ) : (
          <Space orientation="vertical" size={6} style={{ width: '100%' }}>
            {filteredItems.map((item, idx) => {
              const isActive = idx === boundedActiveIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`command-palette-item${isActive ? ' is-active' : ''}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handlePick(item)}
                >
                  <div className="command-palette-left">
                    <span className="command-palette-icon">
                      {categoryIcon(item.category)}
                    </span>
                    <div style={{ minWidth: 0, textAlign: 'left' }}>
                      <div>
                        <Text strong style={{ fontSize: 13 }}>
                          {item.title}
                        </Text>
                      </div>
                      <div>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {item.subtitle}
                        </Text>
                      </div>
                    </div>
                  </div>
                  <Space size={6}>
                    <Tag variant="filled" style={{ fontSize: 10, marginInlineEnd: 0 }}>
                      {item.category}
                    </Tag>
                    <Tag
                      color={item.tagColor}
                      variant="filled"
                      style={{ fontSize: 10, marginInlineEnd: 0 }}
                    >
                      {item.tagText}
                    </Tag>
                  </Space>
                </button>
              );
            })}
          </Space>
        )}
      </div>
    </Modal>
  );
});
