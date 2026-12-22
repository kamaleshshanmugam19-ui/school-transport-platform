import { CarOutlined, CloseCircleFilled, SearchOutlined } from '@ant-design/icons';
import { Input, Tag, Typography } from 'antd';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DELAY_THRESHOLD_MIN } from '../data/mockData';
import { useT, useTransportStore } from '../store/useTransportStore';
import type { Bus } from '../types/transport';

const { Text } = Typography;

interface MapBusSearchBarProps {
  buses: Bus[];
  selectedBusId?: string | null;
  onSelectBus: (bus: Bus) => void;
  onClear: () => void;
}

type BusWithOptionalSeedNumber = Bus & { busNumber?: string };

export const MapBusSearchBar = memo(function MapBusSearchBar({
  buses,
  selectedBusId = null,
  onSelectBus,
  onClear,
}: MapBusSearchBarProps) {
  const t = useT();
  const trips = useTransportStore((s) => s.trips);

  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  const matches = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) {
      return buses.slice(0, 6);
    }
    return buses.filter((b) => {
      const busNum = (b as BusWithOptionalSeedNumber).busNumber ?? '';
      return (
        b.id.toLowerCase().includes(clean) ||
        b.code.toLowerCase().includes(clean) ||
        busNum.toLowerCase().includes(clean) ||
        b.plateNumber.toLowerCase().includes(clean) ||
        b.routeName.toLowerCase().includes(clean) ||
        b.driverName.toLowerCase().includes(clean)
      );
    });
  }, [buses, query]);

  const pickBus = useCallback(
    (bus: Bus) => {
      setQuery(`${bus.code} · ${bus.routeName}`);
      setDropdownOpen(false);
      onSelectBus(bus);
    },
    [onSelectBus],
  );

  const handleClear = useCallback(() => {
    setQuery('');
    setDropdownOpen(false);
    onClear();
  }, [onClear]);

  const handlePressEnter = useCallback(() => {
    const clean = query.trim().toLowerCase();
    if (matches.length === 0) return;
    const exactMatch = matches.find((b) => {
      const busNum = ((b as BusWithOptionalSeedNumber).busNumber ?? '').toLowerCase();
      return (
        b.id.toLowerCase() === clean ||
        b.code.toLowerCase() === clean ||
        busNum === clean ||
        b.plateNumber.toLowerCase() === clean
      );
    });
    pickBus(exactMatch ?? matches[0]);
  }, [matches, pickBus, query]);

  const showClear = Boolean(query.trim()) || Boolean(selectedBusId);

  return (
    <div ref={wrapperRef} className="map-bus-search-wrap">
      <div className="map-bus-search-input-row">
        <Input
          size="middle"
          prefix={<SearchOutlined style={{ color: '#2563EB' }} />}
          placeholder={t('map.searchBusPlaceholder')}
          aria-label={t('map.searchBusPlaceholder')}
          value={query}
          onFocus={() => setDropdownOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setDropdownOpen(true);
          }}
          onPressEnter={handlePressEnter}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setDropdownOpen(false);
            }
          }}
          suffix={
            showClear ? (
              <button
                type="button"
                className="map-bus-search-clear-btn"
                onClick={handleClear}
                aria-label={t('map.clearSearch')}
                title={t('map.clearSearch')}
              >
                <CloseCircleFilled />
              </button>
            ) : null
          }
        />
      </div>

      {dropdownOpen && (
        <div
          className="map-bus-search-dropdown"
          role="listbox"
          aria-label="Matching buses"
        >
          {matches.length === 0 ? (
            <div className="map-bus-search-empty">
              <Text type="secondary" style={{ fontSize: 12 }}>
                No buses match "{query.trim()}"
              </Text>
            </div>
          ) : (
            matches.slice(0, 7).map((bus) => {
              const trip = trips[bus.id];
              const isStopped =
                bus.status === 'idle' ||
                bus.status === 'offline' ||
                bus.status === 'at_destination' ||
                bus.driverStatus === 'offline' ||
                trip?.status === 'completed';
              const isDelayed =
                !isStopped &&
                (bus.delayMinutes > DELAY_THRESHOLD_MIN ||
                  bus.status === 'delayed');

              const statusBadge = isDelayed
                ? { color: 'warning' as const, label: t('status.delayedShort') }
                : isStopped
                  ? { color: 'default' as const, label: t('status.stopped') }
                  : { color: 'success' as const, label: t('status.onTime') };

              const isSelected = bus.id === selectedBusId;

              return (
                <button
                  key={bus.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`map-bus-search-option${
                    isSelected ? ' is-selected' : ''
                  }`}
                  onClick={() => pickBus(bus)}
                >
                  <div className="map-bus-search-opt-main">
                    <div className="map-bus-search-opt-title">
                      <CarOutlined style={{ color: '#2563EB' }} />
                      <Text strong style={{ fontSize: 13 }}>
                        {bus.code}
                      </Text>
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        ({bus.plateNumber})
                      </Text>
                    </div>
                    <Text
                      type="secondary"
                      ellipsis
                      style={{ fontSize: 11, display: 'block' }}
                    >
                      {bus.routeName} · {bus.driverName}
                    </Text>
                  </div>
                  <Tag
                    color={statusBadge.color}
                    variant="filled"
                    style={{ marginInlineEnd: 0, flexShrink: 0 }}
                  >
                    {statusBadge.label}
                  </Tag>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
});
