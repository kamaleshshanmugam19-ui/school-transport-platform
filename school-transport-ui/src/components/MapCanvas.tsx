import {
  AimOutlined,
  CameraOutlined,
  CloseOutlined,
  CompassOutlined,
  EnvironmentOutlined,
  ExportOutlined,
  GlobalOutlined,
  MinusOutlined,
  MoonOutlined,
  NodeIndexOutlined,
  PictureOutlined,
  PlusOutlined,
  RadarChartOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { Button, Dropdown, Space, Tag, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
} from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent, MapOptions } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SCHOOL_CAMPUS,
  SCHOOL_ZONE_SPEED_LIMIT_KMH,
} from '../data/mockData';
import {
  computeDriverPresence,
  computeEtaStatus,
  haversineKm,
  useTransportStore,
} from '../store/useTransportStore';
import type {
  Bus,
  Coordinates,
  LngLatTuple,
  MapViewMode,
  Stop,
  TripReplayPoint,
} from '../types/transport';
import { ErrorBoundary } from './ErrorBoundary';
import { RelativeTime } from './RelativeTime';
import { StreetViewModal } from './StreetViewModal';
import type { StreetViewTarget } from './StreetViewModal';

type GeoJsonData = Exclude<Parameters<GeoJSONSource['setData']>[0], string>;

const EMPTY_FEATURE_COLLECTION: GeoJsonData = {
  type: 'FeatureCollection',
  features: [],
};

const EMPTY_STOPS: Stop[] = [];

const ROUTE_PALETTE = [
  '#2563EB', // Royal Blue (Primary Brand)
  '#F59E0B', // School Bus Amber (Transport Accent)
  '#8B5CF6', // Violet (AI & ML Highlight)
  '#06B6D4', // Sky Cyan
  '#10B981', // Emerald Green
];

function getBusRouteColor(busId: string, index: number): string {
  const numMatch = busId.match(/(\d+)$/);
  if (numMatch) {
    const n = Math.max(0, Number(numMatch[1]) - 1);
    return ROUTE_PALETTE[n % ROUTE_PALETTE.length];
  }
  return ROUTE_PALETTE[index % ROUTE_PALETTE.length];
}

function buildGoogleMapsViewUrl(lat: number, lng: number, zoom: number): string {
  return `https://www.google.com/maps/@${lat.toFixed(6)},${lng.toFixed(6)},${zoom.toFixed(1)}z`;
}

function buildGoogleMapsSearchUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

function buildGoogleMapsStreetViewUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
}

function buildGoogleMapsDirectionsUrl(
  destLat: number,
  destLng: number,
  origin?: Coordinates,
): string {
  if (origin) {
    return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destLat},${destLng}&travelmode=driving`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}`;
}

interface OverlayPayload {
  geofences: GeoJsonData;
  traffic: GeoJsonData;
  naive: GeoJsonData;
  optimised: GeoJsonData;
  whatIfDetours: GeoJsonData;
  showTraffic: boolean;
  showGeofences: boolean;
  showRoutes: boolean;
}

function applyBaseVisibilityToMap(
  map: MapLibreMap,
  view: MapViewMode,
): void {
  const setVis = (layerId: string, visible: boolean) => {
    if (map.getLayer(layerId)) {
      map.setLayoutProperty(
        layerId,
        'visibility',
        visible ? 'visible' : 'none',
      );
    }
  };

  setVis('osm-street-tiles', view === 'street');
  setVis('esri-satellite-tiles', view === 'satellite' || view === 'hybrid');
  setVis('esri-labels-tiles', view === 'hybrid');
  setVis('esri-dark-base-tiles', view === 'dark');
  setVis('esri-dark-labels-tiles', view === 'dark');
  setVis('opentopo-terrain-tiles', view === 'terrain');

  if (map.getLayer('fallback-bg')) {
    map.setPaintProperty(
      'fallback-bg',
      'background-color',
      view === 'dark' || view === 'satellite' || view === 'hybrid'
        ? '#0f172a'
        : '#eef2f6',
    );
  }
  if (map.getLayer('optimised-routes-casing')) {
    map.setPaintProperty(
      'optimised-routes-casing',
      'line-color',
      view === 'dark' ? 'rgba(255,255,255,0.88)' : '#ffffff',
    );
  }
}

function syncOverlaySourcesOnMap(
  map: MapLibreMap,
  payload: OverlayPayload,
): void {
  const geoSrc = map.getSource('school-geofences') as GeoJSONSource | undefined;
  if (geoSrc) geoSrc.setData(payload.geofences);

  const trafficSrc = map.getSource('traffic-routes') as
    | GeoJSONSource
    | undefined;
  if (trafficSrc) trafficSrc.setData(payload.traffic);

  const naiveSrc = map.getSource('naive-routes') as GeoJSONSource | undefined;
  if (naiveSrc) naiveSrc.setData(payload.naive);

  const optSrc = map.getSource('optimised-routes') as GeoJSONSource | undefined;
  if (optSrc) optSrc.setData(payload.optimised);

  const detourSrc = map.getSource('whatif-detour-routes') as
    | GeoJSONSource
    | undefined;
  if (detourSrc) detourSrc.setData(payload.whatIfDetours);

  const setVis = (layerId: string, visible: boolean) => {
    if (map.getLayer(layerId)) {
      map.setLayoutProperty(
        layerId,
        'visibility',
        visible ? 'visible' : 'none',
      );
    }
  };

  setVis('traffic-routes-line', payload.showTraffic);
  setVis('geofences-fill', payload.showGeofences);
  setVis('geofences-outline', payload.showGeofences);
  setVis('naive-routes-casing', payload.showRoutes);
  setVis('naive-routes-line', payload.showRoutes);
  setVis('optimised-routes-casing', payload.showRoutes);
  setVis('optimised-routes-line', payload.showRoutes);
  setVis('whatif-detour-routes-line', payload.showRoutes);
}

function buildWhatIfGeoJson(segments: LngLatTuple[][] | undefined): GeoJsonData {
  if (!segments || segments.length === 0) return EMPTY_FEATURE_COLLECTION;
  return {
    type: 'FeatureCollection',
    features: segments.map((coords, idx) => ({
      type: 'Feature' as const,
      properties: { idx },
      geometry: {
        type: 'LineString' as const,
        coordinates: coords,
      },
    })),
  };
}

// Placeholder for live traffic tiles (TomTom / Google / Mapbox Traffic API) via VITE_TRAFFIC_TILE_URL
const LIVE_TRAFFIC_TILE_URL =
  (import.meta.env.VITE_TRAFFIC_TILE_URL as string | undefined)?.trim() ?? '';

export type MapToolbarVariant = 'admin' | 'driver' | 'parent';

export interface MapCanvasProps {
  buses: Bus[];
  stops?: Stop[];
  selectedBusId?: string | null;
  highlightedStopId?: string | null;
  showNaiveRoute?: boolean;
  showOptimisedRoute?: boolean;
  compareMode?: 'naive' | 'optimised' | 'both';
  fitBusId?: string | null;
  recenterTrigger?: number;
  focusBusTrigger?: number;
  clearInspectTrigger?: number;
  followSelectedBus?: boolean;
  onSelectBus?: (busId: string) => void;
  height?: string | number;
  schoolLocation?: Coordinates;
  schoolLabel?: string;
  fitPadding?: number;
  whatIfDetourSegments?: LngLatTuple[][];
  playbackPoints?: TripReplayPoint[];
  activePlaybackIndex?: number;
  toolbarVariant?: MapToolbarVariant;
}

const BASE_MAP_STYLE: MapOptions['style'] = {
  version: 8,
  sources: {
    'osm-street': {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap contributors',
    },
    'esri-satellite': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: 'Tiles &copy; Esri World Imagery',
    },
    'esri-labels': {
      type: 'raster',
      tiles: [
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 16,
      attribution: '&copy; Esri Reference Labels',
    },
    'esri-dark-base': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 16,
      attribution: '&copy; Esri Dark Gray Canvas · &copy; OpenStreetMap contributors',
    },
    'esri-dark-labels': {
      type: 'raster',
      tiles: [
        'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 16,
      attribution: '&copy; Esri',
    },
    'opentopo-terrain': {
      type: 'raster',
      tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: 'Map data: &copy; OpenStreetMap, SRTM | OpenTopoMap',
    },
  },
  layers: [
    {
      id: 'fallback-bg',
      type: 'background',
      paint: {
        'background-color': '#eef2f6',
      },
    },
    {
      id: 'osm-street-tiles',
      type: 'raster',
      source: 'osm-street',
      layout: { visibility: 'visible' },
      minzoom: 0,
      maxzoom: 19,
    },
    {
      id: 'esri-satellite-tiles',
      type: 'raster',
      source: 'esri-satellite',
      layout: { visibility: 'none' },
      minzoom: 0,
      maxzoom: 19,
    },
    {
      id: 'esri-labels-tiles',
      type: 'raster',
      source: 'esri-labels',
      layout: { visibility: 'none' },
      minzoom: 0,
      maxzoom: 19,
    },
    {
      id: 'esri-dark-base-tiles',
      type: 'raster',
      source: 'esri-dark-base',
      layout: { visibility: 'none' },
      minzoom: 0,
      maxzoom: 19,
    },
    {
      id: 'esri-dark-labels-tiles',
      type: 'raster',
      source: 'esri-dark-labels',
      layout: { visibility: 'none' },
      minzoom: 0,
      maxzoom: 19,
    },
    {
      id: 'opentopo-terrain-tiles',
      type: 'raster',
      source: 'opentopo-terrain',
      layout: { visibility: 'none' },
      minzoom: 0,
      maxzoom: 17,
    },
  ],
};

function buildRouteGeoJson(
  buses: Bus[],
  mode: 'naive' | 'optimised',
  selectedBusId: string | null | undefined,
): GeoJsonData {
  return {
    type: 'FeatureCollection',
    features: buses.map((bus, idx) => ({
      type: 'Feature' as const,
      properties: {
        busId: bus.id,
        selected: bus.id === selectedBusId ? 1 : 0,
        active: bus.activeRouteMode === mode ? 1 : 0,
        routeColor: getBusRouteColor(bus.id, idx),
      },
      geometry: {
        type: 'LineString' as const,
        coordinates: mode === 'naive' ? bus.naivePath : bus.optimisedPath,
      },
    })),
  };
}

function createCircleRing(
  center: Coordinates,
  radiusMeters: number,
  steps = 28,
): LngLatTuple[] {
  const latFactor = 1 / 111_320;
  const lngFactor =
    1 / (111_320 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
  const ring: LngLatTuple[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    ring.push([
      center.lng + Math.cos(angle) * radiusMeters * lngFactor,
      center.lat + Math.sin(angle) * radiusMeters * latFactor,
    ]);
  }
  return ring;
}

function buildGeofencesGeoJson(
  schoolLocation: Coordinates,
  stops: Stop[],
  selectedBusId: string | null | undefined,
  highlightedStopId: string | null | undefined,
): GeoJsonData {
  const visibleStops = selectedBusId
    ? stops.filter((s) => s.busId === selectedBusId)
    : stops;

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature' as const,
        properties: { kind: 'school' },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [createCircleRing(schoolLocation, 240)],
        },
      },
      ...visibleStops.map((stop) => ({
        type: 'Feature' as const,
        properties: {
          kind: stop.id === highlightedStopId ? 'highlighted' : stop.stopKind,
        },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [
            createCircleRing(
              stop.coordinates,
              stop.id === highlightedStopId ? 175 : 140,
            ),
          ],
        },
      })),
    ],
  };
}

function buildTrafficGeoJson(buses: Bus[]): GeoJsonData {
  const features: Array<{
    type: 'Feature';
    properties: { color: string; level: string };
    geometry: { type: 'LineString'; coordinates: LngLatTuple[] };
  }> = [];

  buses.forEach((bus) => {
    const path =
      bus.activeRouteMode === 'optimised' ? bus.optimisedPath : bus.naivePath;
    for (let i = 0; i < path.length - 1; i += 1) {
      const isDelayedBus = bus.delayMinutes > 5;
      let level: 'clear' | 'moderate' | 'heavy' = 'clear';
      if (isDelayedBus) {
        level = i >= 1 && i <= 3 ? 'heavy' : i === 4 ? 'moderate' : 'clear';
      } else if (bus.delayMinutes >= 2) {
        level = i === 2 ? 'moderate' : 'clear';
      } else if (i === 3) {
        level = 'moderate';
      }

      const color =
        level === 'heavy'
          ? '#EF4444'
          : level === 'moderate'
            ? '#F59E0B'
            : '#10B981';

      features.push({
        type: 'Feature',
        properties: { color, level },
        geometry: {
          type: 'LineString',
          coordinates: [path[i], path[i + 1]],
        },
      });
    }
  });

  const arterials: Array<{
    coords: LngLatTuple[];
    color: string;
    level: string;
  }> = [
    {
      coords: [
        [77.618, 12.9718],
        [77.6412, 12.9716],
        [77.662, 12.969],
      ],
      color: '#F59E0B',
      level: 'moderate',
    },
    {
      coords: [
        [77.624, 12.936],
        [77.638, 12.956],
        [77.642, 12.9716],
      ],
      color: '#EF4444',
      level: 'heavy',
    },
    {
      coords: [
        [77.651, 12.926],
        [77.668, 12.958],
        [77.688, 12.981],
      ],
      color: '#10B981',
      level: 'clear',
    },
  ];

  arterials.forEach((art) => {
    features.push({
      type: 'Feature',
      properties: { color: art.color, level: art.level },
      geometry: { type: 'LineString', coordinates: art.coords },
    });
  });

  return {
    type: 'FeatureCollection',
    features,
  };
}

function getBusGeofenceStatus(
  bus: Bus,
  schoolLocation: Coordinates,
  stops: Stop[],
): { label: string; color: 'success' | 'processing' | 'warning' | 'default' } {
  const distToSchoolKm = haversineKm(bus.coordinates, schoolLocation);
  if (distToSchoolKm <= 0.25) {
    return { label: 'Inside School Depot Geofence (250m)', color: 'success' };
  }
  const busStops = stops.filter((s) => s.busId === bus.id);
  const nearbyStop = busStops.find(
    (s) => haversineKm(bus.coordinates, s.coordinates) <= 0.2,
  );
  if (nearbyStop) {
    return {
      label: `Inside ${nearbyStop.name} Geofence (150m)`,
      color: 'processing',
    };
  }
  return { label: 'En Route · Outside Stop Geofences', color: 'default' };
}

interface MapModeOption {
  value: MapViewMode;
  label: string;
  shortLabel: string;
  accentClass: string;
  dotColor: string;
  icon: React.ReactNode;
}

const MAP_MODE_OPTIONS: MapModeOption[] = [
  {
    value: 'street',
    label: 'Street',
    shortLabel: 'Street',
    accentClass: 'is-street',
    dotColor: '#2563eb',
    icon: <GlobalOutlined />,
  },
  {
    value: 'satellite',
    label: 'Satellite',
    shortLabel: 'Sat',
    accentClass: 'is-satellite',
    dotColor: '#059669',
    icon: <PictureOutlined />,
  },
  {
    value: 'hybrid',
    label: 'Hybrid',
    shortLabel: 'Hybrid',
    accentClass: 'is-hybrid',
    dotColor: '#7c3aed',
    icon: <CompassOutlined />,
  },
  {
    value: 'dark',
    label: 'Dark',
    shortLabel: 'Dark',
    accentClass: 'is-dark',
    dotColor: '#4f46e5',
    icon: <MoonOutlined />,
  },
  {
    value: 'terrain',
    label: 'Terrain',
    shortLabel: 'Terrain',
    accentClass: 'is-terrain',
    dotColor: '#d97706',
    icon: <RadarChartOutlined />,
  },
];

function fitMapToBounds(
  map: MapLibreMap,
  buses: Bus[],
  fitBusId: string | null,
  schoolLocation: Coordinates,
  fitPadding: number,
  includeNaive: boolean,
): void {
  const targetBuses = fitBusId
    ? buses.filter((b) => b.id === fitBusId)
    : buses;

  const bounds = new LngLatBounds();
  bounds.extend([schoolLocation.lng, schoolLocation.lat]);

  if (targetBuses.length === 0) {
    map.easeTo({
      center: [schoolLocation.lng, schoolLocation.lat],
      zoom: 12.6,
      duration: 550,
    });
    return;
  }

  targetBuses.forEach((bus) => {
    bounds.extend([bus.coordinates.lng, bus.coordinates.lat]);
    bus.optimisedPath.forEach((pt) => bounds.extend(pt));
    if (includeNaive) {
      bus.naivePath.forEach((pt) => bounds.extend(pt));
    }
  });

  map.fitBounds(bounds, {
    padding: fitPadding,
    maxZoom: fitBusId ? 14.3 : 13.0,
    duration: 600,
  });
}

function MapCanvasInner({
  buses,
  stops = EMPTY_STOPS,
  selectedBusId = null,
  highlightedStopId = null,
  showNaiveRoute = true,
  showOptimisedRoute = true,
  compareMode = 'both',
  fitBusId = null,
  recenterTrigger = 0,
  focusBusTrigger = 0,
  clearInspectTrigger = 0,
  followSelectedBus = false,
  onSelectBus,
  height = '100%',
  schoolLocation = SCHOOL_CAMPUS.coordinates,
  schoolLabel = SCHOOL_CAMPUS.shortName,
  fitPadding = 56,
  whatIfDetourSegments,
  playbackPoints,
  activePlaybackIndex = -1,
  toolbarVariant = 'admin',
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const isLoadedRef = useRef(false);
  const busMarkersRef = useRef<globalThis.Map<string, Marker>>(
    new globalThis.Map(),
  );
  const busAnimRef = useRef<
    globalThis.Map<string, { rafId: number; current: [number, number] }>
  >(new globalThis.Map());
  const busMarkerSigRef = useRef<globalThis.Map<string, string>>(
    new globalThis.Map(),
  );
  const stopMarkersRef = useRef<globalThis.Map<string, Marker>>(
    new globalThis.Map(),
  );
  const replayMarkersRef = useRef<globalThis.Map<number, Marker>>(
    new globalThis.Map(),
  );
  const schoolMarkerRef = useRef<Marker | null>(null);
  const clickedPinMarkerRef = useRef<Marker | null>(null);
  const lastRecenterRef = useRef<number>(recenterTrigger);
  const onSelectBusRef = useRef(onSelectBus);
  const syncedRouteCacheRef = useRef<{
    key: string;
    traffic: GeoJsonData;
    naive: GeoJsonData;
    optimised: GeoJsonData;
  }>({
    key: '',
    traffic: EMPTY_FEATURE_COLLECTION,
    naive: EMPTY_FEATURE_COLLECTION,
    optimised: EMPTY_FEATURE_COLLECTION,
  });

  const themeMode = useTransportStore((s) => s.themeMode);
  const prevThemeRef = useRef(themeMode);

  const [mapView, setMapView] = useState<MapViewMode>(
    themeMode === 'dark' ? 'dark' : 'street',
  );
  const [showTraffic, setShowTraffic] = useState<boolean>(false);
  const [showGeofences, setShowGeofences] = useState<boolean>(true);
  const [showRoutes, setShowRoutes] = useState<boolean>(true);
  const [streetPickMode, setStreetPickMode] = useState<boolean>(false);
  const [inspectPin, setInspectPin] = useState<StreetViewTarget | null>(null);
  const [streetModalTarget, setStreetModalTarget] =
    useState<StreetViewTarget | null>(null);
  const [viewportCoords, setViewportCoords] = useState<{
    lat: number;
    lng: number;
    zoom: number;
  }>(() => ({
    lat: buses[0]?.coordinates.lat ?? schoolLocation.lat,
    lng: buses[0]?.coordinates.lng ?? schoolLocation.lng,
    zoom: 13.2,
  }));

  const statusNowMs = useTransportStore(
    (s) => Math.floor(s.nowMs / 2000) * 2000,
  );
  const trips = useTransportStore((s) => s.trips);
  const alerts = useTransportStore((s) => s.alerts);

  // Sync Dark / Light app theme toggle automatically while keeping manual Terrain/Satellite/Hybrid choices
  useEffect(() => {
    if (prevThemeRef.current === themeMode) return;
    prevThemeRef.current = themeMode;
    setMapView((curr) => {
      if (themeMode === 'dark' && curr === 'street') return 'dark';
      if (themeMode === 'light' && curr === 'dark') return 'street';
      return curr;
    });
  }, [themeMode]);

  const busCriticalMap = useMemo(() => {
    const map: Record<string, 'sos' | 'deviation'> = {};
    alerts.forEach((a) => {
      if (a.acknowledged) return;
      if (a.category === 'breakdown') {
        map[a.busId] = 'sos';
      } else if (a.category === 'anomaly' && !map[a.busId]) {
        map[a.busId] = 'deviation';
      }
    });
    return map;
  }, [alerts]);

  const shouldShowNaive =
    showRoutes &&
    (compareMode === 'naive' || (compareMode === 'both' && showNaiveRoute));
  const shouldShowOptimised =
    showRoutes &&
    (compareMode === 'optimised' ||
      (compareMode === 'both' && showOptimisedRoute));

  const geofencesGeoJson = useMemo<GeoJsonData>(
    () =>
      showGeofences
        ? buildGeofencesGeoJson(
            schoolLocation,
            stops,
            selectedBusId,
            highlightedStopId,
          )
        : EMPTY_FEATURE_COLLECTION,
    [schoolLocation, stops, selectedBusId, highlightedStopId, showGeofences],
  );

  const routeTopologySig = useMemo(
    () =>
      buses
        .map(
          (b) =>
            `${b.id}:${b.activeRouteMode}:${b.delayMinutes}:${b.naivePath.length}:${b.optimisedPath.length}`,
        )
        .join('|'),
    [buses],
  );

  const routeSyncKey = `${routeTopologySig}|${selectedBusId ?? ''}|${showTraffic ? 1 : 0}|${shouldShowNaive ? 1 : 0}|${shouldShowOptimised ? 1 : 0}`;

  const whatIfDetoursGeoJson = useMemo<GeoJsonData>(
    () =>
      showRoutes
        ? buildWhatIfGeoJson(whatIfDetourSegments)
        : EMPTY_FEATURE_COLLECTION,
    [showRoutes, whatIfDetourSegments],
  );

  const overlayPayloadRef = useRef<OverlayPayload>({
    geofences: geofencesGeoJson,
    traffic: EMPTY_FEATURE_COLLECTION,
    naive: EMPTY_FEATURE_COLLECTION,
    optimised: EMPTY_FEATURE_COLLECTION,
    whatIfDetours: whatIfDetoursGeoJson,
    showTraffic,
    showGeofences,
    showRoutes,
  });

  const latestDataRef = useRef({
    buses,
    stops,
    selectedBusId,
    highlightedStopId,
    showNaiveRoute,
    showOptimisedRoute,
    compareMode,
    mapView,
    showTraffic,
    streetPickMode,
    schoolLocation,
    schoolLabel,
    fitBusId,
    fitPadding,
  });

  useEffect(() => {
    onSelectBusRef.current = onSelectBus;
  }, [onSelectBus]);

  useEffect(() => {
    latestDataRef.current = {
      buses,
      stops,
      selectedBusId,
      highlightedStopId,
      showNaiveRoute,
      showOptimisedRoute,
      compareMode,
      mapView,
      showTraffic,
      streetPickMode,
      schoolLocation,
      schoolLabel,
      fitBusId,
      fitPadding,
    };
  }, [
    buses,
    stops,
    selectedBusId,
    highlightedStopId,
    showNaiveRoute,
    showOptimisedRoute,
    compareMode,
    mapView,
    showTraffic,
    streetPickMode,
    schoolLocation,
    schoolLabel,
    fitBusId,
    fitPadding,
  ]);

  const runFitBounds = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const current = latestDataRef.current;
    fitMapToBounds(
      map,
      current.buses,
      current.fitBusId,
      current.schoolLocation,
      current.fitPadding,
      current.showNaiveRoute,
    );
  }, []);

  // Initialize MapLibre once per mount
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initial = latestDataRef.current;
    const map = new MapLibreMap({
      container,
      style: BASE_MAP_STYLE,
      center: [initial.schoolLocation.lng, initial.schoolLocation.lat],
      zoom: 12.2,
      attributionControl: false,
    });

    map.addControl(
      new NavigationControl({ showCompass: true, showZoom: false }),
      'bottom-right',
    );
    map.addControl(new AttributionControl({ compact: true }), 'bottom-left');

    mapRef.current = map;

    const ensureOverlays = () => {
      let recreated = false;
      const addEmptySource = (id: string) => {
        if (!map.getSource(id)) {
          map.addSource(id, {
            type: 'geojson',
            data: EMPTY_FEATURE_COLLECTION,
          });
          recreated = true;
        }
      };

      addEmptySource('school-geofences');
      addEmptySource('traffic-routes');
      addEmptySource('naive-routes');
      addEmptySource('optimised-routes');
      addEmptySource('whatif-detour-routes');

      if (!map.getLayer('geofences-fill')) {
        map.addLayer({
          id: 'geofences-fill',
          type: 'fill',
          source: 'school-geofences',
          paint: {
            'fill-color': [
              'match',
              ['get', 'kind'],
              'school',
              '#6366f1',
              'highlighted',
              '#f59e0b',
              '#06b6d4',
            ],
            'fill-opacity': 0.14,
            'fill-opacity-transition': { duration: 850, delay: 0 },
          },
        });
      }
      if (!map.getLayer('geofences-outline')) {
        map.addLayer({
          id: 'geofences-outline',
          type: 'line',
          source: 'school-geofences',
          paint: {
            'line-color': [
              'match',
              ['get', 'kind'],
              'school',
              '#6366f1',
              'highlighted',
              '#d97706',
              '#06b6d4',
            ],
            'line-width': [
              'case',
              ['==', ['get', 'kind'], 'highlighted'],
              2.5,
              1.6,
            ],
            'line-dasharray': [2, 2],
            'line-opacity': 0.78,
          },
        });
      }
      if (!map.getLayer('traffic-routes-line')) {
        map.addLayer({
          id: 'traffic-routes-line',
          type: 'line',
          source: 'traffic-routes',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
            visibility: 'none',
          },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 8,
            'line-opacity': 0.74,
          },
        });
      }
      if (!map.getLayer('naive-routes-casing')) {
        map.addLayer({
          id: 'naive-routes-casing',
          type: 'line',
          source: 'naive-routes',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#ffffff',
            'line-width': ['case', ['==', ['get', 'selected'], 1], 6, 3.5],
            'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.75, 0.35],
          },
        });
      }
      if (!map.getLayer('naive-routes-line')) {
        map.addLayer({
          id: 'naive-routes-line',
          type: 'line',
          source: 'naive-routes',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#f59e0b',
            'line-width': ['case', ['==', ['get', 'selected'], 1], 3.8, 2.2],
            'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.9, 0.5],
            'line-dasharray': [2, 2],
          },
        });
      }
      if (!map.getLayer('optimised-routes-casing')) {
        map.addLayer({
          id: 'optimised-routes-casing',
          type: 'line',
          source: 'optimised-routes',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#ffffff',
            'line-width': ['case', ['==', ['get', 'selected'], 1], 7.5, 5],
            'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.94, 0.7],
          },
        });
      }
      if (!map.getLayer('optimised-routes-line')) {
        map.addLayer({
          id: 'optimised-routes-line',
          type: 'line',
          source: 'optimised-routes',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': ['get', 'routeColor'],
            'line-width': ['case', ['==', ['get', 'selected'], 1], 4.8, 3],
            'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.98, 0.76],
          },
        });
      }
      if (!map.getLayer('whatif-detour-routes-line')) {
        map.addLayer({
          id: 'whatif-detour-routes-line',
          type: 'line',
          source: 'whatif-detour-routes',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#8B5CF6',
            'line-width': 4.5,
            'line-dasharray': [2, 1.5],
            'line-opacity': 0.94,
          },
        });
      }

      if (recreated) {
        const current = latestDataRef.current;
        syncOverlaySourcesOnMap(map, overlayPayloadRef.current);
        applyBaseVisibilityToMap(map, current.mapView);
      }
    };

    map.on('load', () => {
      isLoadedRef.current = true;
      ensureOverlays();
      const current = latestDataRef.current;
      syncOverlaySourcesOnMap(map, overlayPayloadRef.current);
      applyBaseVisibilityToMap(map, current.mapView);
    });

    map.on('style.load', () => {
      if (!isLoadedRef.current) return;
      ensureOverlays();
    });

    map.on('styledata', () => {
      if (!isLoadedRef.current) return;
      ensureOverlays();
    });

    map.on('moveend', () => {
      const center = map.getCenter();
      setViewportCoords({
        lat: center.lat,
        lng: center.lng,
        zoom: map.getZoom(),
      });
    });

    map.on('click', (e: MapLayerMouseEvent) => {
      const d = latestDataRef.current;
      const clickedCoords: Coordinates = {
        lat: e.lngLat.lat,
        lng: e.lngLat.lng,
      };
      const nearSchool =
        haversineKm(clickedCoords, d.schoolLocation) <= 0.25;
      const nearStop = d.stops.find(
        (s) => haversineKm(clickedCoords, s.coordinates) <= 0.18,
      );

      if (!d.streetPickMode) {
        setInspectPin({
          kind: 'point',
          title: nearStop ? `Near ${nearStop.name}` : 'Pinned Map Location',
          subtitle: nearStop?.landmark,
          coordinates: clickedCoords,
          scheduledTime: `${clickedCoords.lat.toFixed(5)}, ${clickedCoords.lng.toFixed(5)}`,
          geofenceStatus: nearSchool
            ? 'Inside School Depot Geofence (250m)'
            : nearStop
              ? `Inside ${nearStop.name} Geofence (150m)`
              : 'Custom Dropped Pin',
          geofenceColor: nearSchool || nearStop ? 'success' : 'default',
        });
        return;
      }

      const target: StreetViewTarget = {
        kind: nearStop ? 'stop' : 'point',
        title: nearStop ? nearStop.name : 'Selected Map Coordinate',
        subtitle: nearStop?.landmark,
        coordinates: clickedCoords,
        scheduledTime: nearStop
          ? `${nearStop.scheduledTime} (Est. ${nearStop.estimatedTime})`
          : 'On-Demand Inspection',
        geofenceStatus: nearSchool
          ? 'Inside School Depot Geofence (250m)'
          : nearStop
            ? `Inside ${nearStop.name} Geofence (150m)`
            : 'Custom Point (Outside Stop Geofences)',
        geofenceColor: nearSchool || nearStop ? 'success' : 'default',
      };
      setStreetPickMode(false);
      setStreetModalTarget(target);
    });

    const schoolEl = document.createElement('div');
    schoolEl.className = 'map-school-pin';
    schoolEl.style.cursor = 'pointer';
    schoolEl.title = `${initial.schoolLabel} · Click to open campus in Google Maps`;
    schoolEl.innerHTML = `<span class="map-school-halo"></span><span class="map-school-shield">🏛</span><span class="map-school-label">${initial.schoolLabel}</span>`;
    schoolEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const d = latestDataRef.current;
      setInspectPin({
        kind: 'school',
        title: `${d.schoolLabel} · School Campus`,
        subtitle: 'School Transport Depot',
        coordinates: d.schoolLocation,
        scheduledTime: 'Campus Depot Hub · 250m Geofence',
        geofenceStatus: 'Inside School Depot Geofence (250m)',
        geofenceColor: 'success',
      });
    });
    schoolMarkerRef.current = new Marker({
      element: schoolEl,
      anchor: 'center',
    })
      .setLngLat([initial.schoolLocation.lng, initial.schoolLocation.lat])
      .addTo(map);

    const handleResize = () => {
      map.resize();
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', handleResize);

    const busMarkers = busMarkersRef.current;
    const busAnims = busAnimRef.current;
    const busMarkerSigs = busMarkerSigRef.current;
    const stopMarkers = stopMarkersRef.current;
    const replayMarkers = replayMarkersRef.current;

    return () => {
      window.removeEventListener('resize', handleResize);
      resizeObserver.disconnect();
      busAnims.forEach((entry) => {
        if (entry.rafId) window.cancelAnimationFrame(entry.rafId);
      });
      busAnims.clear();
      busMarkers.forEach((m) => m.remove());
      busMarkers.clear();
      busMarkerSigs.clear();
      stopMarkers.forEach((m) => m.remove());
      stopMarkers.clear();
      replayMarkers.forEach((m) => m.remove());
      replayMarkers.clear();
      schoolMarkerRef.current?.remove();
      schoolMarkerRef.current = null;
      clickedPinMarkerRef.current?.remove();
      clickedPinMarkerRef.current = null;
      isLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Sync clicked empty-spot marker visual indicator
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (inspectPin?.kind === 'point') {
      if (!clickedPinMarkerRef.current) {
        const el = document.createElement('div');
        el.className = 'map-dropped-pin';
        el.innerHTML = '<span class="map-dropped-pin-core">📍</span>';
        clickedPinMarkerRef.current = new Marker({
          element: el,
          anchor: 'bottom',
        })
          .setLngLat([inspectPin.coordinates.lng, inspectPin.coordinates.lat])
          .addTo(map);
      } else {
        clickedPinMarkerRef.current.setLngLat([
          inspectPin.coordinates.lng,
          inspectPin.coordinates.lat,
        ]);
      }
    } else if (clickedPinMarkerRef.current) {
      clickedPinMarkerRef.current.remove();
      clickedPinMarkerRef.current = null;
    }
  }, [inspectPin]);

  // Gentle GPU paint pulse on visible geofence fill polygons
  useEffect(() => {
    if (!showGeofences) return;
    let bright = false;
    const pulseTimer = window.setInterval(() => {
      const map = mapRef.current;
      if (!map || !isLoadedRef.current || !map.getLayer('geofences-fill')) {
        return;
      }
      bright = !bright;
      map.setPaintProperty('geofences-fill', 'fill-opacity', bright ? 0.24 : 0.1);
    }, 950);
    return () => window.clearInterval(pulseTimer);
  }, [showGeofences]);

  // Sync Map View (Street / Satellite / Hybrid / Dark / Terrain)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;
    applyBaseVisibilityToMap(map, mapView);
  }, [mapView]);

  // Update School Depot marker
  useEffect(() => {
    const marker = schoolMarkerRef.current;
    if (!marker) return;
    marker.setLngLat([schoolLocation.lng, schoolLocation.lat]);
    const el = marker.getElement();
    el.innerHTML = `<span class="map-school-halo"></span><span class="map-school-shield">🏛</span><span class="map-school-label">${schoolLabel}</span>`;
  }, [schoolLocation.lat, schoolLocation.lng, schoolLabel]);

  // Sync Geofences, Traffic, and Route GeoJSON layers in-place (skipping route rebuilds on GPS-only ticks)
  useEffect(() => {
    if (syncedRouteCacheRef.current.key !== routeSyncKey) {
      syncedRouteCacheRef.current = {
        key: routeSyncKey,
        traffic: showTraffic
          ? buildTrafficGeoJson(buses)
          : EMPTY_FEATURE_COLLECTION,
        naive: shouldShowNaive
          ? buildRouteGeoJson(buses, 'naive', selectedBusId)
          : EMPTY_FEATURE_COLLECTION,
        optimised: shouldShowOptimised
          ? buildRouteGeoJson(buses, 'optimised', selectedBusId)
          : EMPTY_FEATURE_COLLECTION,
      };
    }

    const nextOverlay: OverlayPayload = {
      geofences: geofencesGeoJson,
      traffic: syncedRouteCacheRef.current.traffic,
      naive: syncedRouteCacheRef.current.naive,
      optimised: syncedRouteCacheRef.current.optimised,
      whatIfDetours: whatIfDetoursGeoJson,
      showTraffic,
      showGeofences,
      showRoutes,
    };
    overlayPayloadRef.current = nextOverlay;

    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;
    syncOverlaySourcesOnMap(map, nextOverlay);
  }, [
    buses,
    selectedBusId,
    routeSyncKey,
    geofencesGeoJson,
    whatIfDetoursGeoJson,
    showTraffic,
    showGeofences,
    showRoutes,
    shouldShowNaive,
    shouldShowOptimised,
  ]);

  // Sync Bus Markers smoothly in-place
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const activeBusIds = new Set(buses.map((b) => b.id));
    busMarkersRef.current.forEach((marker, id) => {
      if (!activeBusIds.has(id)) {
        const anim = busAnimRef.current.get(id);
        if (anim?.rafId) window.cancelAnimationFrame(anim.rafId);
        busAnimRef.current.delete(id);
        marker.remove();
        busMarkersRef.current.delete(id);
        busMarkerSigRef.current.delete(id);
      }
    });

    buses.forEach((bus) => {
      const trip = trips[bus.id];
      const presence = computeDriverPresence(
        bus.driverStatus,
        bus.lastSeenAt,
        trip?.status,
        statusNowMs,
      );
      const etaStatus = computeEtaStatus(
        bus.delayMinutes,
        bus.lastPingAt,
        statusNowMs,
      );
      const isOverspeed = bus.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH;
      const criticalFlag = busCriticalMap[bus.id];

      // Emerald Green (#10B981) Active & On Time
      // Amber Orange (#F59E0B) Delayed >5 min / Stale GPS
      // Crimson Red (#EF4444) SOS / Route Deviation / Overspeed
      // Slate Grey (#64748B) Offline
      // Sky Cyan (#06B6D4) Online / Idle
      const statusColor =
        criticalFlag || isOverspeed
          ? '#EF4444'
          : presence === 'offline'
            ? '#64748B'
            : etaStatus === 'delayed' || presence === 'stale'
              ? '#F59E0B'
              : presence === 'online' || bus.status === 'idle'
                ? '#06B6D4'
                : '#10B981';

      const isSelected = bus.id === selectedBusId;

      let marker = busMarkersRef.current.get(bus.id);
      if (!marker) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'map-bus-marker';
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          onSelectBusRef.current?.(bus.id);
          const d = latestDataRef.current;
          const liveBus = d.buses.find((b) => b.id === bus.id) ?? bus;
          const gf = getBusGeofenceStatus(liveBus, d.schoolLocation, d.stops);
          setInspectPin({
            kind: 'bus',
            busId: liveBus.id,
            driverName: liveBus.driverName,
            lastUpdatedAt: liveBus.lastPingAt,
            title: `${liveBus.code} · ${liveBus.routeName}`,
            subtitle: `Driver: ${liveBus.driverName} · ${liveBus.speedKmh} km/h`,
            coordinates: liveBus.coordinates,
            scheduledTime: `Live ETA: ${liveBus.etaToDestinationMinutes} mins`,
            geofenceStatus: gf.label,
            geofenceColor: gf.color,
            speedKmh: liveBus.speedKmh,
            isOverspeed: liveBus.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH,
          });
        });
        marker = new Marker({ element: el, anchor: 'center' })
          .setLngLat([bus.coordinates.lng, bus.coordinates.lat])
          .addTo(map);
        busMarkersRef.current.set(bus.id, marker);
        busAnimRef.current.set(bus.id, {
          rafId: 0,
          current: [bus.coordinates.lng, bus.coordinates.lat],
        });
      }

      // Smoothly interpolate marker coordinates via rAF so panning/zooming stay locked
      const targetLng = bus.coordinates.lng;
      const targetLat = bus.coordinates.lat;
      const prevAnim = busAnimRef.current.get(bus.id);
      if (!prevAnim) {
        marker.setLngLat([targetLng, targetLat]);
        busAnimRef.current.set(bus.id, {
          rafId: 0,
          current: [targetLng, targetLat],
        });
      } else {
        const [startLng, startLat] = prevAnim.current;
        const delta =
          Math.abs(targetLng - startLng) + Math.abs(targetLat - startLat);
        if (delta > 1e-6) {
          if (prevAnim.rafId) {
            window.cancelAnimationFrame(prevAnim.rafId);
          }
          const durationMs = 680;
          const startedAt = performance.now();
          const m = marker;
          const busIdKey = bus.id;
          const stepFrame = (nowTs: number) => {
            const elapsed = nowTs - startedAt;
            const rawT = Math.min(1, elapsed / durationMs);
            const eased = 1 - Math.pow(1 - rawT, 3);
            const nextLng = startLng + (targetLng - startLng) * eased;
            const nextLat = startLat + (targetLat - startLat) * eased;
            m.setLngLat([nextLng, nextLat]);
            const rec = busAnimRef.current.get(busIdKey);
            if (rec) {
              rec.current = [nextLng, nextLat];
              if (rawT < 1) {
                rec.rafId = window.requestAnimationFrame(stepFrame);
              } else {
                rec.rafId = 0;
              }
            }
          };
          prevAnim.rafId = window.requestAnimationFrame(stepFrame);
        }
      }

      const sig = `${statusColor}|${presence}|${isSelected ? 1 : 0}|${bus.status}|${Math.round(bus.headingDeg)}|${bus.speedKmh}|${bus.code}|${bus.routeName}|${isOverspeed ? 1 : 0}|${criticalFlag ?? ''}`;
      if (busMarkerSigRef.current.get(bus.id) === sig) {
        return;
      }
      busMarkerSigRef.current.set(bus.id, sig);

      const el = marker.getElement();
      el.className = `map-bus-marker is-presence-${presence}${
        isSelected ? ' is-selected' : ''
      }${bus.status === 'en_route' && presence === 'active' ? ' is-live' : ''}${
        isOverspeed || Boolean(criticalFlag) ? ' is-overspeed' : ''
      }`;
      el.style.setProperty('--bus-color', statusColor);

      const stateTag =
        criticalFlag === 'sos'
          ? '<span class="map-bus-state-tag is-overspeed">SOS</span>'
          : isOverspeed
            ? `<span class="map-bus-state-tag is-overspeed">⚠ ${bus.speedKmh}</span>`
            : presence === 'stale'
              ? '<span class="map-bus-state-tag is-stale">STALE</span>'
              : presence === 'offline'
                ? '<span class="map-bus-state-tag is-offline">OFF</span>'
                : '';

      el.title = `${bus.code} · ${bus.routeName} (${presence.toUpperCase()} · ${bus.speedKmh} km/h)`;
      el.innerHTML = `
        <span class="map-bus-pulse"></span>
        <span class="map-bus-chip">
          <span class="map-bus-arrow" style="transform: rotate(${bus.headingDeg}deg)">▲</span>
          <span>${bus.code}</span>
          ${stateTag}
        </span>
      `;
    });
  }, [buses, trips, selectedBusId, statusNowMs, busCriticalMap]);

  // Sync Historical Replay breadcrumb & late-GPS markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const pts = playbackPoints ?? [];
    const activeIndices = new Set(pts.map((p) => p.index));
    replayMarkersRef.current.forEach((m, idx) => {
      if (!activeIndices.has(idx)) {
        m.remove();
        replayMarkersRef.current.delete(idx);
      }
    });

    pts.forEach((pt) => {
      let marker = replayMarkersRef.current.get(pt.index);
      if (!marker) {
        const el = document.createElement('div');
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          setInspectPin({
            kind: 'point',
            title: `${pt.timestampLabel} Telemetry (${pt.speedKmh} km/h)`,
            subtitle: pt.note,
            coordinates: { lat: pt.lat, lng: pt.lng },
            scheduledTime: pt.isLateGpsPoint
              ? `Late GPS Point (+${pt.delayMinutes}m delay)`
              : `Elapsed +${pt.elapsedMinutes}m`,
            geofenceStatus: pt.isLateGpsPoint
              ? 'Late Telemetry Point'
              : 'Historical Replay Waypoint',
            geofenceColor: pt.isLateGpsPoint ? 'warning' : 'default',
            speedKmh: pt.speedKmh,
            isOverspeed: pt.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH,
          });
        });
        marker = new Marker({ element: el, anchor: 'center' })
          .setLngLat([pt.lng, pt.lat])
          .addTo(map);
        replayMarkersRef.current.set(pt.index, marker);
      }

      marker.setLngLat([pt.lng, pt.lat]);
      const el = marker.getElement();
      const isReached =
        activePlaybackIndex >= 0 && pt.index <= activePlaybackIndex;
      const isCurrent = pt.index === activePlaybackIndex;
      el.className = `map-replay-dot${
        pt.isLateGpsPoint ? ' is-late-gps' : ''
      }${isReached ? ' is-reached' : ''}${isCurrent ? ' is-current' : ''}`;
      el.title = pt.isLateGpsPoint
        ? `Late GPS (${pt.timestampLabel} · +${pt.delayMinutes}m delay · ${pt.speedKmh} km/h)`
        : `${pt.timestampLabel} (${pt.speedKmh} km/h)`;
      el.innerHTML = pt.isLateGpsPoint ? '!' : '';
    });
  }, [playbackPoints, activePlaybackIndex]);

  // Sync Stop Markers with pulsing Gold/Orange ring on child/highlighted stop
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const visibleStops = selectedBusId
      ? stops.filter((s) => s.busId === selectedBusId)
      : stops;
    const visibleIds = new Set(visibleStops.map((s) => s.id));

    stopMarkersRef.current.forEach((marker, id) => {
      if (!visibleIds.has(id)) {
        marker.remove();
        stopMarkersRef.current.delete(id);
      }
    });

    visibleStops.forEach((stop) => {
      const isHighlighted = stop.id === highlightedStopId;
      let marker = stopMarkersRef.current.get(stop.id);
      if (!marker) {
        const el = document.createElement('div');
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const d = latestDataRef.current;
          const liveStop = d.stops.find((s) => s.id === stop.id) ?? stop;
          setInspectPin({
            kind: 'stop',
            title: `#${liveStop.sequence} ${liveStop.name}`,
            subtitle: liveStop.landmark,
            coordinates: liveStop.coordinates,
            scheduledTime: `${liveStop.scheduledTime} (Est. ${liveStop.estimatedTime})`,
            geofenceStatus: `150m ${liveStop.stopKind.toUpperCase()} Geofence · Active`,
            geofenceColor: 'processing',
          });
        });
        marker = new Marker({ element: el, anchor: 'center' })
          .setLngLat([stop.coordinates.lng, stop.coordinates.lat])
          .addTo(map);
        stopMarkersRef.current.set(stop.id, marker);
      }

      marker.setLngLat([stop.coordinates.lng, stop.coordinates.lat]);
      const el = marker.getElement();
      const kindBadge = stop.stopKind === 'pickup' ? 'P' : 'D';
      el.className = `map-stop-marker status-${stop.status} kind-${stop.stopKind}${
        isHighlighted ? ' is-highlighted' : ''
      }`;
      el.title = `${stop.sequence}. ${stop.name} (${stop.stopKind.toUpperCase()} · ${stop.estimatedTime}) — Click for Street View`;
      el.innerHTML = `
        <span class="map-stop-ring-wrap">
          ${isHighlighted ? '<span class="map-stop-gold-ring"></span>' : ''}
          <span class="map-stop-dot">${stop.sequence}</span>
        </span>
        ${
          selectedBusId
            ? `<span class="map-stop-tag"><span class="map-kind-pill kind-${stop.stopKind}">${kindBadge}</span> ${stop.name}${
                isHighlighted ? ' ★' : ''
              }</span>`
            : ''
        }
      `;
    });
  }, [stops, selectedBusId, highlightedStopId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    lastRecenterRef.current = recenterTrigger;
    const current = latestDataRef.current;
    fitMapToBounds(
      map,
      current.buses,
      fitBusId,
      schoolLocation,
      fitPadding,
      current.showNaiveRoute,
    );
  }, [fitBusId, recenterTrigger, fitPadding, schoolLocation]);

  const selectedBus = buses.find((b) => b.id === selectedBusId);
  const selectedLat = selectedBus?.coordinates.lat;
  const selectedLng = selectedBus?.coordinates.lng;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !followSelectedBus || selectedLat == null || selectedLng == null)
      return;
    map.easeTo({
      center: [selectedLng, selectedLat],
      duration: 700,
    });
  }, [followSelectedBus, selectedLat, selectedLng]);

  // Smooth flyTo + open bus info popup when user picks a bus from search bar
  const lastFocusTriggerRef = useRef<number>(focusBusTrigger);
  useEffect(() => {
    if (
      focusBusTrigger <= 0 ||
      focusBusTrigger === lastFocusTriggerRef.current
    ) {
      return;
    }
    lastFocusTriggerRef.current = focusBusTrigger;
    const map = mapRef.current;
    const current = latestDataRef.current;
    const targetBus = current.buses.find(
      (b) => b.id === current.selectedBusId,
    );
    if (!map || !targetBus) return;

    map.flyTo({
      center: [targetBus.coordinates.lng, targetBus.coordinates.lat],
      zoom: Math.max(map.getZoom(), 15.0),
      speed: 1.25,
      curve: 1.35,
      essential: true,
    });

    const gf = getBusGeofenceStatus(
      targetBus,
      current.schoolLocation,
      current.stops,
    );
    setStreetPickMode(false);
    setInspectPin({
      kind: 'bus',
      busId: targetBus.id,
      driverName: targetBus.driverName,
      lastUpdatedAt: targetBus.lastPingAt,
      title: `${targetBus.code} · ${targetBus.routeName}`,
      subtitle: `Driver: ${targetBus.driverName} · ${targetBus.speedKmh} km/h`,
      coordinates: targetBus.coordinates,
      scheduledTime: `Live ETA: ${targetBus.etaToDestinationMinutes} mins`,
      geofenceStatus: gf.label,
      geofenceColor: gf.color,
      speedKmh: targetBus.speedKmh,
      isOverspeed: targetBus.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH,
    });
  }, [focusBusTrigger]);

  // Clear open inspect popup when search bar is cleared
  const lastClearTriggerRef = useRef<number>(clearInspectTrigger);
  useEffect(() => {
    if (
      clearInspectTrigger <= 0 ||
      clearInspectTrigger === lastClearTriggerRef.current
    ) {
      return;
    }
    lastClearTriggerRef.current = clearInspectTrigger;
    setInspectPin(null);
  }, [clearInspectTrigger]);

  const quickStops = useMemo(() => {
    const list = selectedBusId
      ? stops.filter((s) => s.busId === selectedBusId)
      : stops;
    return list.slice(0, 12);
  }, [stops, selectedBusId]);

  const handleOpenStreetViewShortcut = useCallback(() => {
    if (streetPickMode) {
      setStreetPickMode(false);
      return;
    }
    if (inspectPin) {
      setStreetModalTarget(inspectPin);
      return;
    }
    if (highlightedStopId) {
      const targetStop = stops.find((s) => s.id === highlightedStopId);
      if (targetStop) {
        setStreetModalTarget({
          kind: 'stop',
          title: `#${targetStop.sequence} ${targetStop.name}`,
          subtitle: targetStop.landmark,
          coordinates: targetStop.coordinates,
          scheduledTime: `${targetStop.scheduledTime} (Est. ${targetStop.estimatedTime})`,
          geofenceStatus: `150m ${targetStop.stopKind.toUpperCase()} Geofence · Active`,
          geofenceColor: 'processing',
        });
        return;
      }
    }
    const targetBus = selectedBus ?? (buses.length === 1 ? buses[0] : null);
    if (targetBus) {
      const gf = getBusGeofenceStatus(targetBus, schoolLocation, stops);
      setStreetModalTarget({
        kind: 'bus',
        title: `${targetBus.code} · ${targetBus.routeName}`,
        subtitle: `Driver: ${targetBus.driverName} · ${targetBus.speedKmh} km/h`,
        coordinates: targetBus.coordinates,
        scheduledTime: `Live ETA: ${targetBus.etaToDestinationMinutes} mins`,
        geofenceStatus: gf.label,
        geofenceColor: gf.color,
        speedKmh: targetBus.speedKmh,
        isOverspeed: targetBus.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH,
      });
      return;
    }
    setStreetPickMode(true);
  }, [
    streetPickMode,
    inspectPin,
    highlightedStopId,
    stops,
    selectedBus,
    buses,
    schoolLocation,
  ]);

  const handleZoomIn = useCallback(() => {
    mapRef.current?.zoomIn({ duration: 240 });
  }, []);

  const handleZoomOut = useCallback(() => {
    mapRef.current?.zoomOut({ duration: 240 });
  }, []);

  const parentStyleMenuItems = useMemo<MenuProps['items']>(
    () => [
      ...MAP_MODE_OPTIONS.map((opt) => ({
        key: opt.value,
        label: (
          <Space size={8}>
            <span
              className="map-mode-dot"
              style={{ background: opt.dotColor }}
            />
            <span>{opt.label}</span>
          </Space>
        ),
        onClick: () => setMapView(opt.value),
      })),
      { type: 'divider' as const },
      {
        key: 'toggle-geofences',
        label: (
          <Space size={8}>
            <RadarChartOutlined style={{ color: '#06b6d4' }} />
            <span>Geofences: {showGeofences ? 'ON' : 'OFF'}</span>
          </Space>
        ),
        onClick: () => setShowGeofences((v) => !v),
      },
      {
        key: 'toggle-routes',
        label: (
          <Space size={8}>
            <NodeIndexOutlined style={{ color: '#2563eb' }} />
            <span>Routes: {showRoutes ? 'ON' : 'OFF'}</span>
          </Space>
        ),
        onClick: () => setShowRoutes((v) => !v),
      },
    ],
    [showGeofences, showRoutes],
  );

  const activeModeMeta =
    MAP_MODE_OPTIONS.find((m) => m.value === mapView) ?? MAP_MODE_OPTIONS[0];
  const isCompactHeight =
    typeof height === 'number' && height > 0 && height <= 240;
  const isDriverCompact = toolbarVariant === 'driver';
  const isParentFriendly = toolbarVariant === 'parent';

  const focusBus = selectedBus ?? (buses.length === 1 ? buses[0] : null);
  const toolbarGoogleMapsUrl = buildGoogleMapsViewUrl(
    (isDriverCompact || isParentFriendly) && focusBus
      ? focusBus.coordinates.lat
      : viewportCoords.lat,
    (isDriverCompact || isParentFriendly) && focusBus
      ? focusBus.coordinates.lng
      : viewportCoords.lng,
    viewportCoords.zoom,
  );
  const driverNextStop = useMemo(
    () =>
      (highlightedStopId
        ? stops.find((s) => s.id === highlightedStopId)
        : null) ??
      stops.find((s) => s.status === 'next') ??
      stops[0] ??
      null,
    [highlightedStopId, stops],
  );
  const driverNavUrl =
    isDriverCompact && focusBus && driverNextStop
      ? buildGoogleMapsDirectionsUrl(
          driverNextStop.coordinates.lat,
          driverNextStop.coordinates.lng,
          focusBus.coordinates,
        )
      : null;

  return (
    <div
      className={`map-canvas-shell${streetPickMode ? ' is-street-pick' : ''}`}
      style={{ height: typeof height === 'number' ? `${height}px` : height }}
    >
      <div ref={containerRef} className="map-canvas-inner" />

      {/* Top-Right All-in-One Colorful Map Mode Switcher */}
      <div
        className={`map-top-right-controls variant-${toolbarVariant}`}
        role="toolbar"
        aria-label="Map style switcher"
      >
        {isParentFriendly ? (
          <Space size={6} wrap>
            <Dropdown
              menu={{ items: parentStyleMenuItems, selectedKeys: [mapView] }}
              trigger={['click']}
            >
              <button
                type="button"
                className={`map-mode-pill is-active ${activeModeMeta.accentClass}`}
              >
                {activeModeMeta.icon}
                <span>Map Style: {activeModeMeta.label}</span>
              </button>
            </Dropdown>
          </Space>
        ) : (
          <div className="map-mode-pill-row">
            {MAP_MODE_OPTIONS.map((opt) => {
              const isActive = mapView === opt.value;
              return (
                <Tooltip key={opt.value} title={`${opt.label} Map View`}>
                  <button
                    type="button"
                    aria-pressed={isActive}
                    className={`map-mode-pill ${opt.accentClass}${
                      isActive ? ' is-active' : ''
                    }${isDriverCompact ? ' is-icon-only' : ''}`}
                    onClick={() => setMapView(opt.value)}
                  >
                    {opt.icon}
                    {!isDriverCompact && <span>{opt.shortLabel}</span>}
                  </button>
                </Tooltip>
              );
            })}
          </div>
        )}
      </div>

      {/* Overlay Toggle Chips Bar (Traffic, Geofences, Routes, 360° Street View) */}
      <div
        className={`map-overlay-chips-bar variant-${toolbarVariant}`}
        role="toolbar"
        aria-label="Map overlays"
      >
        <Tooltip
          title={
            LIVE_TRAFFIC_TILE_URL
              ? 'Live Traffic Tiles Active'
              : 'Toggle color-coded simulated traffic overlay'
          }
        >
          <button
            type="button"
            aria-pressed={showTraffic}
            className={`map-overlay-chip is-traffic${showTraffic ? ' is-active' : ''}`}
            onClick={() => setShowTraffic((v) => !v)}
          >
            <span className="map-traffic-trio" aria-hidden="true">
              <i style={{ background: '#10B981' }} />
              <i style={{ background: '#F59E0B' }} />
              <i style={{ background: '#EF4444' }} />
            </span>
            {!isDriverCompact && <span>Traffic</span>}
          </button>
        </Tooltip>

        {!isParentFriendly && (
          <>
            <Tooltip title="Toggle pulsing school & stop geofence boundaries">
              <button
                type="button"
                aria-pressed={showGeofences}
                className={`map-overlay-chip is-geofence${
                  showGeofences ? ' is-active' : ''
                }`}
                onClick={() => setShowGeofences((v) => !v)}
              >
                <RadarChartOutlined />
                {!isDriverCompact && <span>Geofences</span>}
              </button>
            </Tooltip>

            <Tooltip title="Toggle route polylines">
              <button
                type="button"
                aria-pressed={showRoutes}
                className={`map-overlay-chip is-routes${
                  showRoutes ? ' is-active' : ''
                }`}
                onClick={() => setShowRoutes((v) => !v)}
              >
                <NodeIndexOutlined />
                {!isDriverCompact && <span>Routes</span>}
              </button>
            </Tooltip>
          </>
        )}

        <Tooltip title="Inspect 360° Google Street View at bus, stop, or map point">
          <button
            type="button"
            aria-pressed={streetPickMode}
            className={`map-overlay-chip is-streetview${
              streetPickMode ? ' is-active' : ''
            }`}
            onClick={handleOpenStreetViewShortcut}
          >
            <CameraOutlined />
            {!isDriverCompact && (
              <span>{isParentFriendly ? 'Street View' : '360° View'}</span>
            )}
          </button>
        </Tooltip>

        <Tooltip title="Open current map view / active bus in Google Maps">
          <a
            href={toolbarGoogleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="map-overlay-chip is-gmaps"
            aria-label="Open in Google Maps"
          >
            <ExportOutlined />
            {!isDriverCompact && (
              <span>{isParentFriendly ? 'Google Maps' : 'Open in Google Maps'}</span>
            )}
          </a>
        </Tooltip>

        {driverNavUrl && (
          <Tooltip
            title={`Navigate Next Stop (${driverNextStop?.name ?? ''}) in Google Maps`}
          >
            <a
              href={driverNavUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="map-overlay-chip is-nav-next"
              aria-label="Navigate Next Stop in Google Maps"
            >
              <SendOutlined />
            </a>
          </Tooltip>
        )}
      </div>

      {/* Bottom-Left Simulated Traffic Legend + Compact Markers Key */}
      {showTraffic && (
        <div className="map-traffic-legend" role="status">
          <span className="traffic-legend-title">Simulated Traffic</span>
          <span className="traffic-item">
            <i style={{ background: '#10B981' }} /> Clear
          </span>
          <span className="traffic-item">
            <i style={{ background: '#F59E0B' }} /> Moderate
          </span>
          <span className="traffic-item">
            <i style={{ background: '#EF4444' }} /> Heavy
          </span>
        </div>
      )}

      {!showTraffic && !isCompactHeight && !isDriverCompact && (
        <div className="map-bottom-status-key" aria-hidden="true">
          <span>
            <i style={{ background: '#10B981' }} /> On Time
          </span>
          <span>
            <i style={{ background: '#F59E0B' }} /> Delayed/Stale
          </span>
          <span>
            <i style={{ background: '#EF4444' }} /> SOS/Offline
          </span>
          <span>
            <i style={{ background: '#06B6D4' }} /> Online Idle
          </span>
        </div>
      )}

      {/* Custom Theme-Matched Recenter / Fit & Zoom +/- Controls */}
      <div className={`map-zoom-recenter-stack variant-${toolbarVariant}`}>
        <Tooltip title={isParentFriendly ? 'Fit to My Bus' : 'Recenter / Fit All'}>
          <Button
            size="small"
            className="map-control-btn is-fit-btn"
            icon={<AimOutlined />}
            onClick={runFitBounds}
          >
            {isParentFriendly ? 'Fit to My Bus' : ''}
          </Button>
        </Tooltip>
        <div className="map-zoom-pair">
          <Tooltip title="Zoom In">
            <Button
              size="small"
              className="map-control-btn"
              icon={<PlusOutlined />}
              onClick={handleZoomIn}
              aria-label="Zoom in"
            />
          </Tooltip>
          <Tooltip title="Zoom Out">
            <Button
              size="small"
              className="map-control-btn"
              icon={<MinusOutlined />}
              onClick={handleZoomOut}
              aria-label="Zoom out"
            />
          </Tooltip>
        </div>
      </div>

      {/* Bottom-Right Pick Any Map Point Button */}
      {!isDriverCompact && !isCompactHeight && (
        <div className="map-bottom-right-streetview">
          <Tooltip title="Pick any point on map for 360° Street View">
            <Button
              size="small"
              type={streetPickMode ? 'primary' : 'default'}
              danger={streetPickMode}
              icon={<CameraOutlined />}
              onClick={() => setStreetPickMode((v) => !v)}
            >
              {streetPickMode ? 'Click Map...' : 'Pick 360°'}
            </Button>
          </Tooltip>
        </div>
      )}

      {/* Street View Pick Mode Helper Bar */}
      {streetPickMode && (
        <div className="map-street-pick-banner">
          <Space size={8} wrap>
            <Tag color="magenta" variant="solid" style={{ marginInlineEnd: 0 }}>
              360° STREET VIEW PICK
            </Tag>
            <span style={{ fontSize: 12 }}>
              Tap any road on the map or pick a stop:
            </span>
            {quickStops.length > 0 && (
              <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                {quickStops.slice(0, 4).map((s) => (
                  <Button
                    key={s.id}
                    size="small"
                    onClick={() => {
                      setStreetPickMode(false);
                      setStreetModalTarget({
                        kind: 'stop',
                        title: `#${s.sequence} ${s.name}`,
                        subtitle: s.landmark,
                        coordinates: s.coordinates,
                        scheduledTime: `${s.scheduledTime} (Est. ${s.estimatedTime})`,
                        geofenceStatus: `150m ${s.stopKind.toUpperCase()} Geofence · Active`,
                        geofenceColor: 'processing',
                      });
                    }}
                  >
                    #{s.sequence} {s.name}
                  </Button>
                ))}
              </div>
            )}
            <Button
              size="small"
              type="text"
              icon={<CloseOutlined />}
              onClick={() => setStreetPickMode(false)}
            />
          </Space>
        </div>
      )}

      {/* Selected Stop / Bus / Campus / Dropped Pin Inspect Popup with Google Maps Actions */}
      {inspectPin && !streetPickMode && (() => {
        const livePopupBus =
          inspectPin.kind === 'bus' && inspectPin.busId
            ? buses.find((b) => b.id === inspectPin.busId) ?? null
            : null;
        const popupCoords = livePopupBus?.coordinates ?? inspectPin.coordinates;
        const popupSpeed = livePopupBus?.speedKmh ?? inspectPin.speedKmh;
        const popupDriver = livePopupBus?.driverName ?? inspectPin.driverName;
        const popupLastUpdated =
          livePopupBus?.lastPingAt ?? inspectPin.lastUpdatedAt;
        const popupTitle = livePopupBus
          ? `${livePopupBus.code} · ${livePopupBus.routeName}`
          : inspectPin.title;

        return (
          <div className="map-inspect-card" role="dialog" aria-label="Location quick actions">
            <div style={{ minWidth: 0, flex: '1 1 200px' }}>
              <div className="map-inspect-title">
                <EnvironmentOutlined style={{ color: '#e11d48' }} />
                <span>{popupTitle}</span>
                {(livePopupBus
                  ? livePopupBus.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH
                  : inspectPin.isOverspeed) && (
                  <Tag color="error" variant="solid" style={{ marginInlineEnd: 0 }}>
                    Overspeed Alert (&gt;{SCHOOL_ZONE_SPEED_LIMIT_KMH} km/h)
                  </Tag>
                )}
              </div>
              <div className="map-inspect-meta">
                {popupDriver ? `Driver: ${popupDriver} · ` : ''}
                {inspectPin.scheduledTime}
                {typeof popupSpeed === 'number' ? ` · ${popupSpeed} km/h` : ''}
                {popupLastUpdated ? (
                  <>
                    {' '}
                    · Updated <RelativeTime timestamp={popupLastUpdated} />
                  </>
                ) : null}{' '}
                · {popupCoords.lat.toFixed(5)}, {popupCoords.lng.toFixed(5)}
              </div>
            </div>

          <Space size={6} wrap>
            {inspectPin.kind === 'bus' && (
              <>
                <Button
                  size="small"
                  type="primary"
                  icon={<ExportOutlined />}
                  href={buildGoogleMapsSearchUrl(
                    popupCoords.lat,
                    popupCoords.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open in Google Maps
                </Button>
                <Button
                  size="small"
                  icon={<CameraOutlined />}
                  href={buildGoogleMapsStreetViewUrl(
                    popupCoords.lat,
                    popupCoords.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Street View
                </Button>
              </>
            )}

            {inspectPin.kind === 'stop' && (
              <>
                <Button
                  size="small"
                  icon={<EnvironmentOutlined />}
                  href={buildGoogleMapsSearchUrl(
                    inspectPin.coordinates.lat,
                    inspectPin.coordinates.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Location
                </Button>
                <Button
                  size="small"
                  type="primary"
                  icon={<SendOutlined />}
                  href={buildGoogleMapsDirectionsUrl(
                    inspectPin.coordinates.lat,
                    inspectPin.coordinates.lng,
                    isDriverCompact && focusBus ? focusBus.coordinates : undefined,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Get Directions
                </Button>
                <Button
                  size="small"
                  icon={<CameraOutlined />}
                  href={buildGoogleMapsStreetViewUrl(
                    inspectPin.coordinates.lat,
                    inspectPin.coordinates.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Street View
                </Button>
              </>
            )}

            {inspectPin.kind === 'school' && (
              <>
                <Button
                  size="small"
                  type="primary"
                  icon={<ExportOutlined />}
                  href={buildGoogleMapsSearchUrl(
                    inspectPin.coordinates.lat,
                    inspectPin.coordinates.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Campus in Google Maps
                </Button>
                <Button
                  size="small"
                  icon={<SendOutlined />}
                  href={buildGoogleMapsDirectionsUrl(
                    inspectPin.coordinates.lat,
                    inspectPin.coordinates.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Get Directions
                </Button>
                <Button
                  size="small"
                  icon={<CameraOutlined />}
                  href={buildGoogleMapsStreetViewUrl(
                    inspectPin.coordinates.lat,
                    inspectPin.coordinates.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Street View
                </Button>
              </>
            )}

            {inspectPin.kind === 'point' && (
              <>
                <Button
                  size="small"
                  type="primary"
                  icon={<ExportOutlined />}
                  href={buildGoogleMapsSearchUrl(
                    inspectPin.coordinates.lat,
                    inspectPin.coordinates.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Point in Google Maps
                </Button>
                <Button
                  size="small"
                  icon={<CameraOutlined />}
                  href={buildGoogleMapsStreetViewUrl(
                    inspectPin.coordinates.lat,
                    inspectPin.coordinates.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Street View
                </Button>
              </>
            )}

            <Button
              size="small"
              danger
              icon={<CameraOutlined />}
              onClick={() => setStreetModalTarget(inspectPin)}
            >
              360° Modal
            </Button>
            <Button
              size="small"
              type="text"
              icon={<CloseOutlined />}
              onClick={() => setInspectPin(null)}
              aria-label="Close pin card"
            />
          </Space>
        </div>
        );
      })()}

      <StreetViewModal
        target={streetModalTarget}
        onClose={() => setStreetModalTarget(null)}
      />
    </div>
  );
}

export const MapCanvas = memo(function MapCanvas(props: MapCanvasProps) {
  return (
    <ErrorBoundary compact title="Map canvas failed to initialize">
      <MapCanvasInner {...props} />
    </ErrorBoundary>
  );
});
