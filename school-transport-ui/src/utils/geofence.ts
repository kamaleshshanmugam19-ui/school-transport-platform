import type {
  Coordinates,
  GeofenceNotificationType,
  Stop,
} from '../types/transport';

export const DEFAULT_GEOFENCE_RADIUS_METERS = 200;
export const DEFAULT_STOP_GEOFENCE_METERS = DEFAULT_GEOFENCE_RADIUS_METERS;
export const DEFAULT_SCHOOL_GATE_GEOFENCE_METERS = DEFAULT_GEOFENCE_RADIUS_METERS;
export const ARRIVED_CORE_RADIUS_METERS = 85;

export interface GeofenceTarget {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  isSchoolGate?: boolean;
}

export interface GeofenceMatch {
  targetId: string;
  stopName: string;
  type: GeofenceNotificationType;
  distanceMeters: number;
  isSchoolGate: boolean;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes the great-circle Haversine distance in metres between two WGS84 coordinates.
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const earthRadiusMeters = 6_371_000;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);

  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      sinHalfLng *
      sinHalfLng;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(earthRadiusMeters * c * 10) / 10;
}

/**
 * Builds normalized geofence checkpoint targets (route stops + school campus gate).
 */
export function buildRouteGeofenceTargets(
  stops: Stop[],
  schoolCoords?: Coordinates | null,
  schoolGateLabel = 'School Gate',
): GeofenceTarget[] {
  const targets: GeofenceTarget[] = stops.map((stop) => ({
    id: stop.id,
    name: stop.name,
    lat: stop.coordinates.lat,
    lng: stop.coordinates.lng,
    radiusMeters: DEFAULT_STOP_GEOFENCE_METERS,
    isSchoolGate: false,
  }));

  if (schoolCoords) {
    targets.push({
      id: 'school-gate',
      name: schoolGateLabel,
      lat: schoolCoords.lat,
      lng: schoolCoords.lng,
      radiusMeters: DEFAULT_SCHOOL_GATE_GEOFENCE_METERS,
      isSchoolGate: true,
    });
  }

  return targets;
}

/**
 * Evaluates a bus's coordinates against route stops and school gate geofences,
 * returning newly entered targets that have not yet alerted during the current trip.
 */
export function detectGeofenceEntries(
  busCoords: Coordinates,
  targets: GeofenceTarget[],
  alertedTargetIds: ReadonlySet<string>,
  options?: { allowSchoolGate?: boolean },
): GeofenceMatch[] {
  const allowSchoolGate = options?.allowSchoolGate ?? true;
  const matches: GeofenceMatch[] = [];

  for (const target of targets) {
    if (alertedTargetIds.has(target.id)) continue;
    if (target.isSchoolGate && !allowSchoolGate) continue;

    const distanceMeters = calculateDistanceMeters(
      busCoords.lat,
      busCoords.lng,
      target.lat,
      target.lng,
    );

    if (distanceMeters <= target.radiusMeters) {
      const type: GeofenceNotificationType =
        distanceMeters <= ARRIVED_CORE_RADIUS_METERS ? 'arrived' : 'approaching';

      matches.push({
        targetId: target.id,
        stopName: target.name,
        type,
        distanceMeters: Math.round(distanceMeters),
        isSchoolGate: Boolean(target.isSchoolGate),
      });
    }
  }

  return matches;
}
