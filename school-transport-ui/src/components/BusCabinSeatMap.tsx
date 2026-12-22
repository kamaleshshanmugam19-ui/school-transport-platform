import { CarOutlined } from '@ant-design/icons';
import { Flex, Space, Tag, Tooltip, Typography } from 'antd';
import { memo, useMemo } from 'react';
import { useT } from '../store/useTransportStore';
import type { Bus, Stop, Student } from '../types/transport';

const { Text } = Typography;

interface BusCabinSeatMapProps {
  bus: Bus;
  students: Student[];
  stops: Stop[];
  selectedSeatNumber: number | null;
  excludeStudentId?: string;
  onSelectSeat: (seatNumber: number) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export const BusCabinSeatMap = memo(function BusCabinSeatMap({
  bus,
  students,
  stops,
  selectedSeatNumber,
  excludeStudentId,
  onSelectSeat,
}: BusCabinSeatMapProps) {
  const t = useT();

  const stopNameById = useMemo(() => {
    const map: Record<string, string> = {};
    stops.forEach((s) => {
      map[s.id] = s.name;
    });
    return map;
  }, [stops]);

  const occupantBySeat = useMemo(() => {
    const map = new Map<number, Student>();
    students.forEach((stu) => {
      if (stu.busId === bus.id && stu.id !== excludeStudentId && stu.seatNumber) {
        map.set(stu.seatNumber, stu);
      }
    });
    return map;
  }, [students, bus.id, excludeStudentId]);

  const rows = useMemo(() => {
    const totalRows = Math.ceil(bus.capacity / 4);
    const list: Array<{
      rowKey: string;
      leftSlots: Array<{ key: string; seatNo: number | null }>;
      rightSlots: Array<{ key: string; seatNo: number | null }>;
    }> = [];
    for (let r = 0; r < totalRows; r += 1) {
      const base = r * 4;
      const makeSlot = (offset: number) => {
        const candidate = base + offset;
        return {
          key: `slot-${candidate}`,
          seatNo: candidate <= bus.capacity ? candidate : null,
        };
      };
      list.push({
        rowKey: `cabin-row-${base + 1}`,
        leftSlots: [makeSlot(1), makeSlot(2)],
        rightSlots: [makeSlot(3), makeSlot(4)],
      });
    }
    return list;
  }, [bus.capacity]);

  const occupiedCount = occupantBySeat.size;
  const remainingCount = Math.max(0, bus.capacity - occupiedCount);

  return (
    <div className="bus-cabin-shell">
      <Flex
        justify="space-between"
        align="center"
        wrap="wrap"
        gap={6}
        style={{ marginBottom: 8 }}
      >
        <Text strong style={{ fontSize: 12 }}>
          {t('seatMap.title')} · {bus.code}
        </Text>
        <Space size={6} wrap>
          <span className="seat-legend-chip is-available">
            Available ({remainingCount})
          </span>
          <span className="seat-legend-chip is-occupied">
            Occupied ({occupiedCount})
          </span>
          <span className="seat-legend-chip is-selected">
            {selectedSeatNumber ? `Selected (#${selectedSeatNumber})` : 'Selected'}
          </span>
        </Space>
      </Flex>

      <div className="bus-cabin-front">
        <Tag color="default" variant="filled" icon={<CarOutlined />}>
          DRIVER CABIN · FRONT
        </Tag>
        <Text type="secondary" style={{ fontSize: 11 }}>
          2×2 Layout · Central Aisle
        </Text>
      </div>

      <div className="bus-cabin-grid" role="group" aria-label={`Seat map for ${bus.code}`}>
        {rows.map((row) => {
          const renderSlot = (slot: { key: string; seatNo: number | null }) => {
            if (!slot.seatNo) {
              return (
                <span
                  key={slot.key}
                  className="bus-seat-spacer"
                  aria-hidden="true"
                />
              );
            }
            const seatNo = slot.seatNo;
            const occupant = occupantBySeat.get(seatNo);
            const isSelected = selectedSeatNumber === seatNo;
            const stopName = occupant
              ? stopNameById[occupant.stopId] ?? 'Assigned Stop'
              : '';
            const tooltipTitle = occupant
              ? `Seat #${seatNo} · ${occupant.name} (${occupant.grade}) · Stop: ${stopName}`
              : `Seat #${seatNo} · Available (click to select)`;
            const stateClass = occupant
              ? 'is-occupied'
              : isSelected
                ? 'is-selected'
                : 'is-available';

            return (
              <Tooltip title={tooltipTitle} key={seatNo}>
                <button
                  type="button"
                  disabled={Boolean(occupant)}
                  className={`bus-seat-btn ${stateClass}`}
                  onClick={() => onSelectSeat(seatNo)}
                >
                  <span className="bus-seat-num">{seatNo}</span>
                  <span className="bus-seat-sub">
                    {occupant
                      ? getInitials(occupant.name)
                      : isSelected
                        ? '✓'
                        : 'Open'}
                  </span>
                </button>
              </Tooltip>
            );
          };

          return (
            <div className="bus-cabin-row" key={row.rowKey}>
              <div className="bus-cabin-pair">{row.leftSlots.map(renderSlot)}</div>
              <div className="bus-cabin-aisle">AISLE</div>
              <div className="bus-cabin-pair">{row.rightSlots.map(renderSlot)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
});
