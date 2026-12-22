export type UserRole = 'parent' | 'driver' | 'admin';

export type ThemeMode = 'light' | 'dark';

export type MapViewMode = 'street' | 'satellite' | 'hybrid' | 'dark' | 'terrain';

export type DriverPresenceStatus = 'active' | 'online' | 'stale' | 'offline';

export type EtaStatus = 'on_time' | 'delayed' | 'stale';

export type RouteMode = 'naive' | 'optimised';

export type RouteApprovalStatus = 'pending' | 'approved' | 'rejected';

export type BusOperationalStatus =
  | 'en_route'
  | 'delayed'
  | 'idle'
  | 'at_destination'
  | 'offline';

export type StopKind = 'pickup' | 'dropoff';

export type StopStatus = 'completed' | 'next' | 'upcoming' | 'skipped';

export type BoardingStatus = 'waiting' | 'boarded' | 'dropped_off' | 'absent';

export type TripStatus = 'not_started' | 'in_progress' | 'completed';

export type LicenceStatus = 'valid' | 'expiring_soon' | 'suspended';

export type BillingCycle = 'monthly' | 'yearly';

export type PaymentStatus = 'paid' | 'pending' | 'overdue' | 'failed';

export type PaymentMethod = 'UPI' | 'Card' | 'NetBanking';

export interface Coordinates {
  lat: number;
  lng: number;
}

/** GeoJSON-compatible [lng, lat] coordinate pair for MapLibre GL. */
export type LngLatTuple = [number, number];

export interface SchoolCampus {
  id: string;
  code: string;
  name: string;
  shortName: string;
  address: string;
  contactPhone: string;
  coordinates: Coordinates;
}

export interface AuthSession {
  isAuthenticated: boolean;
  role: UserRole;
  userId: string;
  name: string;
  emailOrPhone: string;
  assignedBusId?: string;
  studentId?: string;
  authProvider?: 'firebase' | 'demo';
}

export interface DemoAccount {
  role: UserRole;
  label: string;
  emailOrPhone: string;
  password: string;
  name: string;
  userId: string;
  assignedBusId?: string;
  studentId?: string;
}

export interface Driver {
  id: string;
  schoolId: string;
  name: string;
  phone: string;
  email: string;
  licenceId: string;
  licenceStatus: LicenceStatus;
  licenceExpiry: string;
  available: boolean;
  shiftStatus: 'on_shift' | 'off_shift' | 'standby';
  driverStatus: DriverPresenceStatus;
  lastSeenAt: number;
  assignedBusId: string | null;
}

export interface RouteComparisonMetrics {
  distanceKm: number;
  durationMin: number;
  fuelLiters: number;
  co2Kg: number;
  stopOrderSummary: string[];
}

export interface Stop {
  id: string;
  schoolId: string;
  busId: string;
  name: string;
  landmark: string;
  stopKind: StopKind;
  sequence: number;
  optimisedSequence: number;
  coordinates: Coordinates;
  scheduledTime: string;
  estimatedTime: string;
  baselineEtaMinutes: number;
  predictedEtaMinutes: number;
  etaMinutes: number;
  delayMinutes: number;
  status: StopStatus;
  studentIds: string[];
  distanceFromPrevKm: number;
}

export interface UnassignedStop {
  id: string;
  schoolId: string;
  name: string;
  area: string;
  pendingStudents: number;
  nearestBusCode: string;
  reason: string;
}

export interface LeaveRequestRecord {
  isAbsentToday: boolean;
  date: string;
  reason?: string;
  markedBy: 'parent' | 'driver';
  updatedAt: number;
}

export interface StudentQrPayload {
  studentId: string;
  busId: string;
  timestamp: number;
}

export type GeofenceNotificationType = 'approaching' | 'arrived';

export interface GeofenceNotificationRecord {
  id: string;
  busId: string;
  busCode?: string;
  stopId?: string;
  stopName: string;
  type: GeofenceNotificationType;
  message: string;
  distanceMeters?: number;
  tripId?: string;
  timestamp: number;
}

export interface AttendanceLogRecord {
  id: string;
  studentId: string;
  studentName: string;
  busId: string;
  stopName: string;
  status: BoardingStatus;
  markedBy: string;
  markedByName?: string;
  timestamp: number;
  date?: string;
  source?: 'qr_scan' | 'manual' | 'seed';
}

export interface Student {
  id: string;
  schoolId: string;
  name: string;
  grade: string;
  busId: string;
  stopId: string;
  seatNumber?: number;
  pickupCoordinates: Coordinates;
  dropoffCoordinates: Coordinates;
  parentName: string;
  parentEmail: string;
  parentPhone: string;
  guardianRelation: string;
  boardingStatus: BoardingStatus;
  lastAttendanceAt?: number;
  lastAttendanceStop?: string;
  leaveRequest?: LeaveRequestRecord;
  avatarColor: string;
}

export interface Bus {
  id: string;
  schoolId: string;
  code: string;
  plateNumber: string;
  routeName: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  attendantName: string;
  capacity: number;
  coordinates: Coordinates;
  headingDeg: number;
  speedKmh: number;
  status: BusOperationalStatus;
  driverStatus: DriverPresenceStatus;
  lastSeenAt: number;
  lastPingAt: number;
  delayMinutes: number;
  baselineEtaMinutes: number;
  predictedEtaMinutes: number;
  etaToDestinationMinutes: number;
  nextStopId: string | null;
  activeRouteMode: RouteMode;
  approvalStatus: RouteApprovalStatus;
  naiveMetrics: RouteComparisonMetrics;
  optimisedMetrics: RouteComparisonMetrics;
  naivePath: LngLatTuple[];
  optimisedPath: LngLatTuple[];
}

export interface Trip {
  id: string;
  busId: string;
  direction: 'afternoon_drop' | 'morning_pickup';
  status: TripStatus;
  startedAt: number | null;
  completedAt: number | null;
  currentPathIndex: number;
  gpsIntervalSec: number;
  isSimulating: boolean;
  lastPingAt: number | null;
  pingCount: number;
}

export interface GpsPing {
  id: string;
  busId: string;
  busCode: string;
  tripId: string;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  accuracyMeters: number;
  timestamp: number;
  source: 'simulator' | 'telemetry' | 'manual' | 'jump_test' | 'offline_queue';
  accepted: boolean;
  rejectionReason?: string;
}

export interface Alert {
  id: string;
  schoolId: string;
  dedupeKey: string;
  busId: string;
  busCode: string;
  category:
    | 'arrival'
    | 'delay'
    | 'completion'
    | 'stale'
    | 'anomaly'
    | 'route'
    | 'fee'
    | 'overspeed'
    | 'breakdown'
    | 'leave';
  severity: 'info' | 'warning' | 'error';
  title: string;
  detail: string;
  timestamp: number;
  acknowledged: boolean;
}

export type TransportAlert = Alert;

export interface LocationAccessLog {
  id: string;
  actorRole: UserRole | 'system';
  actorName: string;
  busCode: string;
  studentName?: string;
  action: string;
  timestamp: number;
  status: 'granted' | 'purged' | 'blocked';
}

export interface DeletionRequest {
  id: string;
  schoolId: string;
  studentId: string;
  studentName: string;
  parentName: string;
  busId: string;
  busCode: string;
  reason: string;
  requestedAt: number;
  status: 'pending' | 'purged';
  purgedAt?: number;
}

export interface FeePlanBreakdownItem {
  label: string;
  amountInr: number;
}

export interface FeePlan {
  cycle: BillingCycle;
  title: string;
  totalInr: number;
  savingsNote?: string;
  breakdown: FeePlanBreakdownItem[];
}

export interface PaymentRecord {
  id: string;
  schoolId: string;
  receiptId: string;
  studentId: string;
  studentName: string;
  parentName: string;
  busId: string;
  busCode: string;
  monthKey: string;
  billingPeriod: string;
  cycle: BillingCycle;
  amountInr: number;
  status: PaymentStatus;
  transactionId: string;
  method?: PaymentMethod;
  paidAt: number | null;
  dueDate: string;
}

export interface EtaMaeComparison {
  mlModelName: string;
  mlMaeMinutes: number;
  baselineName: string;
  baselineMaeMinutes: number;
  improvementPct: number;
  sampleWindows: number;
}

export interface DriverSafetyRecord {
  driverId: string;
  busId: string;
  schoolId: string;
  overspeedEvents: number;
  harshBrakingCount: number;
  routeDeviations: number;
  maxRecordedSpeedKmh: number;
  safetyScore: number;
  lastEventAt: number | null;
  lastEventNote: string;
}

export interface TripReplayPoint {
  index: number;
  timestampLabel: string;
  elapsedMinutes: number;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  delayMinutes: number;
  isLateGpsPoint: boolean;
  note?: string;
}

export interface TripStopArrivalEvent {
  stopId: string;
  stopName: string;
  scheduledTime: string;
  actualArrivalTime: string;
  delayMinutes: number;
  status: 'on_time' | 'delayed' | 'skipped';
}

export interface HistoricalTripReplay {
  id: string;
  schoolId: string;
  busId: string;
  busCode: string;
  routeName: string;
  driverName: string;
  dateLabel: string;
  windowLabel: string;
  totalDistanceKm: number;
  points: TripReplayPoint[];
  stopArrivals: TripStopArrivalEvent[];
}
