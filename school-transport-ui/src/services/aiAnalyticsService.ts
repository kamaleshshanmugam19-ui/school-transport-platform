import {
  fetchBackendMaintenancePrediction,
  fetchBackendRoutes,
  optimizeBackendRoute,
  type MaintenancePredictionResponse,
  type RouteOptimizeBackendResponse,
} from '../lib/api';
import type { Bus, Stop } from '../types/transport';

export interface RouteOptimizationResult {
  source: 'backend' | 'fallback';
  data?: RouteOptimizeBackendResponse;
  fallbackReason?: string;
}

export interface MaintenancePredictionResult {
  busId: string;
  source: 'backend' | 'fallback';
  prediction: MaintenancePredictionResponse;
  fallbackReason?: string;
}

export function computeLocalMaintenanceFallback(
  bus: Bus,
): MaintenancePredictionResponse {
  const mileageOffset = Math.round(bus.optimisedMetrics.distanceKm * 420);
  const mileageKm = Math.max(1800, 6200 + mileageOffset);
  const nextServiceKm = 10000;
  const kmUntil = Math.max(0, nextServiceKm - mileageKm);

  let score = 92;
  const factors: string[] = [];

  if (kmUntil <= 800) {
    score -= 22;
    factors.push(`Approaching ${nextServiceKm.toLocaleString('en-IN')} km service interval`);
  } else {
    factors.push(`${kmUntil.toLocaleString('en-IN')} km remaining until scheduled service`);
  }

  if (bus.delayMinutes > 5) {
    score -= 10;
    factors.push(`Recent corridor congestion (+${bus.delayMinutes} min delay)`);
  }

  if (bus.speedKmh > 40) {
    score -= 12;
    factors.push(`High speed load observed (${bus.speedKmh} km/h)`);
  }

  if (bus.driverStatus === 'offline' || bus.driverStatus === 'stale') {
    score -= 8;
    factors.push('Telemetry cadence check recommended');
  }

  const boundedScore = Math.max(35, Math.min(100, score));
  const risk_level: MaintenancePredictionResponse['risk_level'] =
    boundedScore >= 85
      ? 'low'
      : boundedScore >= 70
        ? 'medium'
        : boundedScore >= 50
          ? 'high'
          : 'critical';

  const recommended_action =
    risk_level === 'low'
      ? 'Routine inspection only — all systems nominal.'
      : risk_level === 'medium'
        ? 'Schedule brake & tyre check at next weekend service bay.'
        : 'Immediate preventive workshop inspection recommended.';

  return {
    bus_id: bus.id,
    bus_number: bus.code,
    health_score: boundedScore,
    risk_level,
    mileage_km: mileageKm,
    next_service_km: nextServiceKm,
    km_until_service: kmUntil,
    last_service_date: null,
    days_since_last_service: 45,
    maintenance_log_count: 1,
    recommended_action,
    factors,
  };
}

export async function getMaintenancePredictionWithFallback(
  bus: Bus,
  signal?: AbortSignal,
): Promise<MaintenancePredictionResult> {
  const res = await fetchBackendMaintenancePrediction(bus.id, {
    signal,
    timeoutMs: 5000,
  });

  if (res.ok && res.data) {
    return {
      busId: bus.id,
      source: 'backend',
      prediction: res.data,
    };
  }

  return {
    busId: bus.id,
    source: 'fallback',
    prediction: computeLocalMaintenanceFallback(bus),
    fallbackReason: res.fallbackReason,
  };
}

export async function optimizeRouteWithBackendFallback(input: {
  bus: Bus;
  stops: Stop[];
  applyChanges?: boolean;
}): Promise<RouteOptimizationResult> {
  const { bus, stops, applyChanges = true } = input;
  const sortedStops = [...stops].sort((a, b) => a.sequence - b.sequence);

  const routesRes = await fetchBackendRoutes({ busId: bus.id, timeoutMs: 4500 });
  if (!routesRes.ok) {
    return {
      source: 'fallback',
      fallbackReason: routesRes.fallbackReason,
    };
  }

  const matchedRoute =
    routesRes.data?.find((r) => r.bus_id === bus.id) ?? routesRes.data?.[0];
  const candidateRouteId = matchedRoute?.id ?? 'ROUTE-A';

  const optRes = await optimizeBackendRoute(candidateRouteId, {
    delay_minutes: bus.delayMinutes,
    avg_speed_kmh: Math.max(12, Math.min(55, bus.speedKmh || 24)),
    apply_changes: applyChanges,
    stops_override: sortedStops.map((s) => ({
      id: s.id,
      name: s.name,
      lat: s.coordinates.lat,
      lng: s.coordinates.lng,
      scheduled_time: s.scheduledTime,
      sequence: s.sequence,
    })),
  });

  if (optRes.ok && optRes.data) {
    return {
      source: 'backend',
      data: optRes.data,
    };
  }

  return {
    source: 'fallback',
    fallbackReason: optRes.fallbackReason,
  };
}
