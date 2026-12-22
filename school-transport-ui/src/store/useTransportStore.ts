import { useCallback } from 'react';
import { create } from 'zustand';
import {
  DELAY_THRESHOLD_MIN,
  DEMO_ACCOUNTS,
  FEE_PLANS,
  INITIAL_ACCESS_LOGS,
  INITIAL_ALERTS,
  INITIAL_BUSES,
  INITIAL_DELETION_REQUESTS,
  INITIAL_DRIVERS,
  INITIAL_HISTORICAL_REPLAYS,
  INITIAL_PAYMENTS,
  INITIAL_PINGS,
  INITIAL_SAFETY_RECORDS,
  INITIAL_SCHOOLS,
  INITIAL_STOPS,
  INITIAL_STUDENTS,
  INITIAL_TRIPS,
  INITIAL_UNASSIGNED_STOPS,
  MAX_PLAUSIBLE_JUMP_KM,
  MAX_PLAUSIBLE_SPEED_KMH,
  SCHOOL_CAMPUS,
  SCHOOL_ZONE_SPEED_LIMIT_KMH,
  STALE_THRESHOLD_MS,
} from '../data/mockData';
import { translate } from '../i18n/translations';
import type { Language, TranslationKey } from '../i18n/translations';
import { isFirebaseConfigured } from '../lib/firebase';
import {
  buildGeofenceNotificationDocId,
  createGeofenceNotificationInFirestore,
} from '../services/transportService';
import type {
  Alert,
  AttendanceLogRecord,
  AuthSession,
  BillingCycle,
  BoardingStatus,
  Bus,
  BusOperationalStatus,
  Coordinates,
  DeletionRequest,
  Driver,
  DriverPresenceStatus,
  DriverSafetyRecord,
  EtaStatus,
  GeofenceNotificationRecord,
  GpsPing,
  HistoricalTripReplay,
  LngLatTuple,
  LocationAccessLog,
  PaymentMethod,
  PaymentRecord,
  SchoolCampus,
  Stop,
  StopKind,
  Student,
  ThemeMode,
  Trip,
  UnassignedStop,
  UserRole,
} from '../types/transport';
import {
  buildRouteGeofenceTargets,
  detectGeofenceEntries,
} from '../utils/geofence';

const SESSION_STORAGE_KEY = 'school_transport_session_v1';
const THEME_STORAGE_KEY = 'school_transport_theme_v1';
const LANG_STORAGE_KEY = 'school_transport_lang_v1';

function hasManualThemeOverride(): boolean {
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    return val === 'dark' || val === 'light';
  } catch {
    return false;
  }
}

function loadPersistedTheme(role?: UserRole): ThemeMode {
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'dark' || val === 'light') return val;
    return role === 'admin' ? 'dark' : 'light';
  } catch {
    return role === 'admin' ? 'dark' : 'light';
  }
}

function loadPersistedLang(): Language {
  try {
    const val = window.localStorage.getItem(LANG_STORAGE_KEY);
    return val === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en';
  }
}

function loadPersistedSession(): AuthSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed?.isAuthenticated ? parsed : null;
  } catch {
    return null;
  }
}

function savePersistedSession(session: AuthSession | null): void {
  try {
    if (session) {
      window.sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify(session),
      );
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function computeDriverPresence(
  driverStatus: DriverPresenceStatus,
  lastSeenAt: number,
  tripStatus: Trip['status'] | undefined,
  nowMs: number,
): DriverPresenceStatus {
  if (driverStatus === 'offline') {
    return 'offline';
  }
  if (tripStatus === 'in_progress') {
    if (nowMs - lastSeenAt > STALE_THRESHOLD_MS) {
      return 'stale';
    }
    return 'active';
  }
  return 'online';
}

export function computeEtaStatus(
  delayMinutes: number,
  lastPingAt: number,
  nowMs: number,
): EtaStatus {
  if (nowMs - lastPingAt > STALE_THRESHOLD_MS) {
    return 'stale';
  }
  if (delayMinutes > DELAY_THRESHOLD_MIN) {
    return 'delayed';
  }
  return 'on_time';
}

export function formatSecondsAgo(timestamp: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.round((nowMs - timestamp) / 1000));
  if (diffSec < 60) {
    return `${diffSec}s ago`;
  }
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return secs > 0 ? `${mins}m ${secs}s ago` : `${mins}m ago`;
}

export function getActivePath(bus: Bus): LngLatTuple[] {
  return bus.activeRouteMode === 'optimised'
    ? bus.optimisedPath
    : bus.naivePath;
}

export function getAssignedCountForBus(students: Student[], busId: string): number {
  return students.filter((s) => s.busId === busId).length;
}

export function findNextAvailableSeat(
  students: Student[],
  busId: string,
  capacity: number,
  excludeStudentId?: string,
): number | null {
  const taken = new Set<number>();
  students.forEach((s) => {
    if (s.busId === busId && s.id !== excludeStudentId && s.seatNumber) {
      taken.add(s.seatNumber);
    }
  });
  for (let seat = 1; seat <= capacity; seat += 1) {
    if (!taken.has(seat)) return seat;
  }
  return null;
}

export function computeDriverSafetyScore(
  overspeedEvents: number,
  harshBrakingCount: number,
  routeDeviations: number,
): number {
  return Math.max(
    30,
    Math.min(
      100,
      100 - overspeedEvents * 9 - harshBrakingCount * 5 - routeDeviations * 8,
    ),
  );
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function computeBearingDeg(from: Coordinates, to: Coordinates): number {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatOffsetTime(baseTimeStr: string, delayMinutes: number): string {
  const match = baseTimeStr.match(/^(\d{2}):(\d{2})\s(AM|PM)$/);
  if (!match) return baseTimeStr;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const period = match[3];
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  const totalMinutes = hours * 60 + minutes + delayMinutes;
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const nextH24 = Math.floor(normalized / 60);
  const nextM = normalized % 60;
  const nextPeriod = nextH24 >= 12 ? 'PM' : 'AM';
  const nextH12 = nextH24 % 12 === 0 ? 12 : nextH24 % 12;
  return `${String(nextH12).padStart(2, '0')}:${String(nextM).padStart(2, '0')} ${nextPeriod}`;
}

function upsertAlert(alerts: Alert[], nextAlert: Alert): Alert[] {
  const filtered = alerts.filter((a) => a.dedupeKey !== nextAlert.dedupeKey);
  return [nextAlert, ...filtered].slice(0, 40);
}

function buildInitialAttendanceLogs(
  students: Student[],
  stops: Stop[],
  buses: Bus[],
): AttendanceLogRecord[] {
  const stopNameById = new Map(stops.map((s) => [s.id, s.name]));
  const busById = new Map(buses.map((b) => [b.id, b]));
  const baseMs = Date.now() - 180_000;
  return students
    .filter(
      (s) =>
        s.boardingStatus === 'boarded' || s.boardingStatus === 'dropped_off',
    )
    .slice(0, 8)
    .map((s, idx) => {
      const bus = busById.get(s.busId);
      return {
        id: `seed-att-${s.id}`,
        studentId: s.id,
        studentName: s.name,
        busId: s.busId,
        stopName: stopNameById.get(s.stopId) ?? 'Route Stop',
        status: s.boardingStatus,
        markedBy: bus?.driverId ?? 'drv-01',
        markedByName: bus?.driverName ?? 'Driver',
        timestamp: baseMs - idx * 75_000,
        source: 'seed' as const,
      };
    });
}

function resolveBusStatus(
  delayMinutes: number,
  tripStatus: Trip['status'],
): BusOperationalStatus {
  if (tripStatus === 'completed') return 'at_destination';
  if (tripStatus === 'not_started') return 'idle';
  return delayMinutes > DELAY_THRESHOLD_MIN ? 'delayed' : 'en_route';
}

export interface MutationResult {
  ok: boolean;
  error?: string;
}

export interface RejectedJumpNotice {
  busId: string;
  busCode: string;
  distanceKm: number;
  impliedSpeedKmh: number;
  rejectedCoords: Coordinates;
  keptCoords: Coordinates;
  timestamp: number;
}

const AVATAR_COLORS = [
  '#1677ff',
  '#0d9488',
  '#7c3aed',
  '#d97706',
  '#be185d',
  '#0284c7',
];

interface TransportState {
  session: AuthSession | null;
  otpChallenge: { emailOrPhone: string; otp: string } | null;
  passwordOverrides: Record<string, string>;

  language: Language;
  themeMode: ThemeMode;
  schools: SchoolCampus[];
  selectedSchoolId: string;

  activeRole: UserRole;
  buses: Bus[];
  drivers: Driver[];
  stops: Stop[];
  unassignedStops: UnassignedStop[];
  students: Student[];
  trips: Record<string, Trip>;
  gpsPings: GpsPing[];
  offlineGpsQueue: GpsPing[];
  alerts: Alert[];
  geofenceNotifications: GeofenceNotificationRecord[];
  alertedGeofenceKeys: Record<string, true>;
  attendanceLogs: AttendanceLogRecord[];
  accessLogs: LocationAccessLog[];
  deletionRequests: DeletionRequest[];
  payments: PaymentRecord[];
  safetyRecords: DriverSafetyRecord[];
  historicalReplays: HistoricalTripReplay[];
  selectedBillingCycle: BillingCycle;
  lastRejectedJump: Record<string, RejectedJumpNotice | null>;

  selectedParentStudentId: string;
  previewNoActiveTrip: boolean;
  selectedDriverBusId: string;
  selectedAdminBusId: string | null;
  showNaiveOverlay: boolean;
  nowMs: number;

  // Auth & RBAC
  loginWithCredentials: (
    role: UserRole,
    emailOrPhone: string,
    password: string,
  ) => MutationResult;
  loginWithFirebaseProfile: (profile: {
    uid: string;
    role: UserRole;
    name: string;
    email: string;
    assignedBusId?: string;
    studentId?: string;
  }) => void;
  devSwitchRole: (role: UserRole) => void;
  logout: () => void;
  requestPasswordOtp: (
    emailOrPhone: string,
  ) => MutationResult & { demoOtp?: string };
  verifyOtpAndResetPassword: (
    emailOrPhone: string,
    otp: string,
    newPassword: string,
  ) => MutationResult;

  // Preferences & Multi-School
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  setSelectedSchoolId: (schoolId: string) => void;
  addSchool: (payload: Omit<SchoolCampus, 'id'>) => MutationResult;

  // Navigation / Selection
  setActiveRole: (role: UserRole) => void;
  setSelectedParentStudent: (studentId: string) => void;
  setPreviewNoActiveTrip: (val: boolean) => void;
  setSelectedDriverBus: (busId: string) => void;
  setSelectedAdminBus: (busId: string | null) => void;
  setShowNaiveOverlay: (show: boolean) => void;
  setSelectedBillingCycle: (cycle: BillingCycle) => void;

  // Trip & Live GPS Simulator
  startTrip: (busId: string) => void;
  completeTrip: (busId: string) => void;
  resetTrip: (busId: string) => void;
  toggleSimulation: (busId: string, active?: boolean) => void;
  sendGpsPing: (busId: string, source?: GpsPing['source']) => void;
  advanceStop: (busId: string) => void;
  setStudentBoardingStatus: (studentId: string, status: BoardingStatus) => void;
  toggleStudentBoarding: (studentId: string) => void;
  injectDelay: (busId: string, extraMinutes: number) => void;
  clearDelay: (busId: string) => void;
  simulateStaleGps: (busId: string) => void;
  simulateGoOffline: (busId: string) => void;
  reconnectAndSync: (busId: string) => { syncedCount: number };
  setDriverConnectivity: (busId: string, status: DriverPresenceStatus) => void;
  simulateImpossibleGpsJump: (busId: string) => void;
  dismissJumpNotice: (busId: string) => void;

  // Route & AI Optimisation
  approveOptimisedRoute: (busId: string) => void;
  rejectOptimisedRoute: (busId: string) => void;
  addRouteStop: (payload: {
    busId: string;
    name: string;
    landmark: string;
    stopKind: StopKind;
    scheduledTime: string;
    coordinates: Coordinates;
  }) => MutationResult;
  updateStopDetails: (
    stopId: string,
    patch: Partial<
      Pick<Stop, 'name' | 'landmark' | 'scheduledTime' | 'stopKind' | 'sequence'>
    >,
  ) => void;
  updateBusRouteName: (busId: string, routeName: string) => void;
  assignUnassignedStop: (
    unassignedId: string,
    busId: string,
  ) => MutationResult;

  // Drivers CRUD
  addDriver: (
    payload: Omit<
      Driver,
      'id' | 'schoolId' | 'driverStatus' | 'lastSeenAt'
    > & {
      schoolId?: string;
      driverStatus?: DriverPresenceStatus;
      lastSeenAt?: number;
    },
  ) => MutationResult;
  updateDriver: (
    driverId: string,
    patch: Partial<Omit<Driver, 'id'>>,
  ) => void;
  toggleDriverAvailability: (driverId: string) => void;
  assignDriverToBus: (driverId: string, busId: string | null) => MutationResult;

  // Students CRUD & Seat Capacity
  addStudent: (
    student: Omit<Student, 'id' | 'schoolId' | 'boardingStatus' | 'avatarColor'> & {
      schoolId?: string;
      seatNumber?: number;
    },
  ) => MutationResult;
  updateStudent: (
    studentId: string,
    patch: Partial<
      Pick<
        Student,
        'name' | 'grade' | 'parentName' | 'parentEmail' | 'parentPhone' | 'guardianRelation'
      >
    >,
  ) => void;
  removeStudent: (studentId: string) => void;
  allocateStudentSeat: (
    studentId: string,
    targetBusId: string,
    targetStopId: string,
    seatNumber?: number,
  ) => MutationResult;
  updateBusCapacity: (busId: string, capacity: number) => MutationResult;

  // Driver Safety & Overspeed Analytics
  simulateOverspeed: (busId: string, speedKmh?: number) => void;
  clearBusOverspeed: (busId: string) => void;
  logDriverSafetyEvent: (
    busId: string,
    kind: 'overspeed' | 'harsh_braking' | 'deviation',
  ) => void;
  triggerDriverSos: (
    busId: string,
    kind: 'breakdown' | 'emergency_sos' | 'medical',
    note?: string,
  ) => void;

  // Breakdown "What-If" Simulation Sandbox
  approveBreakdownReassignment: (payload: {
    blockedBusId: string;
    targetBusId: string;
    stopIds: string[];
    studentIds: string[];
    estimatedDetourKm: number;
  }) => MutationResult;

  // Parent Leave / Skip Pickup Today
  setParentSkipPickup: (
    studentId: string,
    skip: boolean,
    date?: string,
    reason?: string,
  ) => MutationResult;

  // Privacy & Deletions
  submitDeletionRequest: (
    studentId: string,
    reason: string,
  ) => MutationResult;
  approveAndPurgeDeletionRequest: (requestId: string) => void;

  // Online Payments (Razorpay Test Mode)
  processRazorpayPayment: (payload: {
    paymentId?: string;
    studentId: string;
    cycle: BillingCycle;
    method: PaymentMethod;
    simulateFailure?: boolean;
    externalTransactionId?: string;
    amountOverrideInr?: number;
  }) => { ok: boolean; record?: PaymentRecord; error?: string };
  mergeRemotePayments: (records: PaymentRecord[]) => void;

  // Alerts & Clock
  acknowledgeAlert: (alertId: string) => void;
  acknowledgeAllAlerts: () => void;
  tickClock: () => void;

  // Firebase Remote Sync
  applyRemoteBusLocation: (loc: {
    busId: string;
    lat: number;
    lng: number;
    speedKmh: number;
    headingDeg: number;
    driverStatus: DriverPresenceStatus;
    timestamp: number;
  }) => void;
  mergeRemoteBuses: (remoteBuses: Bus[]) => void;
  mergeRemoteRoutes: (
    remoteRoutes: Array<{
      busId: string;
      routeName?: string;
      stops?: Stop[];
    }>,
  ) => void;
  recordStudentAttendanceLog: (log: AttendanceLogRecord) => void;
  mergeRemoteAttendance: (records: AttendanceLogRecord[]) => void;
  evaluateBusGeofences: (
    busId: string,
    coords: Coordinates,
    options?: { allowSchoolGate?: boolean; syncToFirestore?: boolean },
  ) => void;
  mergeRemoteGeofenceNotifications: (
    records: GeofenceNotificationRecord[],
  ) => void;
}

const initialSession = loadPersistedSession();

export const useTransportStore = create<TransportState>((set, get) => ({
  session: initialSession,
  otpChallenge: null,
  passwordOverrides: {},

  language: loadPersistedLang(),
  themeMode: loadPersistedTheme(initialSession?.role),
  schools: INITIAL_SCHOOLS,
  selectedSchoolId: INITIAL_SCHOOLS[0].id,

  activeRole: initialSession?.role ?? 'parent',
  buses: INITIAL_BUSES,
  drivers: INITIAL_DRIVERS,
  stops: INITIAL_STOPS,
  unassignedStops: INITIAL_UNASSIGNED_STOPS,
  students: INITIAL_STUDENTS,
  trips: INITIAL_TRIPS,
  gpsPings: INITIAL_PINGS,
  offlineGpsQueue: [],
  alerts: INITIAL_ALERTS,
  geofenceNotifications: [],
  alertedGeofenceKeys: {},
  attendanceLogs: buildInitialAttendanceLogs(
    INITIAL_STUDENTS,
    INITIAL_STOPS,
    INITIAL_BUSES,
  ),
  accessLogs: INITIAL_ACCESS_LOGS,
  deletionRequests: INITIAL_DELETION_REQUESTS,
  payments: INITIAL_PAYMENTS,
  safetyRecords: INITIAL_SAFETY_RECORDS,
  historicalReplays: INITIAL_HISTORICAL_REPLAYS,
  selectedBillingCycle: 'monthly',
  lastRejectedJump: {},

  selectedParentStudentId: initialSession?.studentId ?? 'stu-01',
  previewNoActiveTrip: false,
  selectedDriverBusId: initialSession?.assignedBusId ?? 'bus-05',
  selectedAdminBusId: 'bus-02',
  showNaiveOverlay: true,
  nowMs: Date.now(),

  loginWithCredentials: (role, emailOrPhone, password) => {
    const state = get();
    const key = emailOrPhone.trim().toLowerCase();
    if (!key || !password.trim()) {
      return { ok: false, error: 'Please enter both email/phone and password.' };
    }

    const demoMatch = DEMO_ACCOUNTS.find(
      (a) => a.role === role && a.emailOrPhone.toLowerCase() === key,
    );

    if (demoMatch) {
      const expectedPw = state.passwordOverrides[key] ?? demoMatch.password;
      if (password !== expectedPw) {
        return { ok: false, error: 'Invalid password for demo account.' };
      }
      const nextSession: AuthSession = {
        isAuthenticated: true,
        role,
        userId: demoMatch.userId,
        name: demoMatch.name,
        emailOrPhone: demoMatch.emailOrPhone,
        assignedBusId: demoMatch.assignedBusId,
        studentId: demoMatch.studentId,
      };
      savePersistedSession(nextSession);
      set({
        session: nextSession,
        activeRole: role,
        themeMode: hasManualThemeOverride()
          ? state.themeMode
          : role === 'admin'
            ? 'dark'
            : 'light',
        selectedParentStudentId:
          demoMatch.studentId ?? state.selectedParentStudentId,
        selectedDriverBusId:
          demoMatch.assignedBusId ?? state.selectedDriverBusId,
      });
      return { ok: true };
    }

    // Also allow any registered driver or parent email/phone in state
    if (role === 'driver') {
      const drv = state.drivers.find(
        (d) =>
          d.email.toLowerCase() === key ||
          d.phone.replace(/\s+/g, '') === key.replace(/\s+/g, ''),
      );
      if (drv) {
        const expectedPw = state.passwordOverrides[key] ?? 'Driver@2026';
        if (password !== expectedPw) {
          return { ok: false, error: 'Incorrect password.' };
        }
        const nextSession: AuthSession = {
          isAuthenticated: true,
          role: 'driver',
          userId: drv.id,
          name: drv.name,
          emailOrPhone: drv.email,
          assignedBusId: drv.assignedBusId ?? 'bus-01',
        };
        savePersistedSession(nextSession);
        set({
          session: nextSession,
          activeRole: 'driver',
          selectedDriverBusId: drv.assignedBusId ?? 'bus-01',
        });
        return { ok: true };
      }
    }

    if (role === 'parent') {
      const stu = state.students.find(
        (s) =>
          s.parentEmail.toLowerCase() === key ||
          s.parentPhone.replace(/\s+/g, '') === key.replace(/\s+/g, ''),
      );
      if (stu) {
        const expectedPw = state.passwordOverrides[key] ?? 'Parent@2026';
        if (password !== expectedPw) {
          return { ok: false, error: 'Incorrect password.' };
        }
        const nextSession: AuthSession = {
          isAuthenticated: true,
          role: 'parent',
          userId: `par-${stu.id}`,
          name: stu.parentName,
          emailOrPhone: stu.parentEmail,
          studentId: stu.id,
        };
        savePersistedSession(nextSession);
        set({
          session: nextSession,
          activeRole: 'parent',
          selectedParentStudentId: stu.id,
        });
        return { ok: true };
      }
    }

    return {
      ok: false,
      error: `No ${role} account found for "${emailOrPhone}". Use a demo autofill button below.`,
    };
  },

  loginWithFirebaseProfile: (profile) => {
    const state = get();
    const matchedStudent =
      profile.studentId ??
      state.students.find(
        (s) => s.parentEmail.toLowerCase() === profile.email.toLowerCase(),
      )?.id ??
      state.selectedParentStudentId;
    const matchedDriver = state.drivers.find(
      (d) => d.email.toLowerCase() === profile.email.toLowerCase(),
    );
    const assignedBusId =
      profile.assignedBusId ?? matchedDriver?.assignedBusId ?? undefined;

    const nextSession: AuthSession = {
      isAuthenticated: true,
      role: profile.role,
      userId: profile.uid,
      name: profile.name,
      emailOrPhone: profile.email,
      assignedBusId,
      studentId: matchedStudent,
      authProvider: 'firebase',
    };
    savePersistedSession(nextSession);
    set({
      session: nextSession,
      activeRole: profile.role,
      themeMode: hasManualThemeOverride()
        ? state.themeMode
        : profile.role === 'admin'
          ? 'dark'
          : 'light',
      selectedParentStudentId: matchedStudent,
      selectedDriverBusId: assignedBusId ?? state.selectedDriverBusId,
    });
  },

  devSwitchRole: (role) => {
    const state = get();
    const fallback =
      role === 'driver'
        ? DEMO_ACCOUNTS.find((a) => a.role === 'driver' && a.assignedBusId === 'bus-05') ??
          DEMO_ACCOUNTS.find((a) => a.role === 'driver')
        : DEMO_ACCOUNTS.find((a) => a.role === role);
    if (!fallback) return;

    const nextSession: AuthSession = {
      isAuthenticated: true,
      role,
      userId: fallback.userId,
      name: fallback.name,
      emailOrPhone: fallback.emailOrPhone,
      assignedBusId: fallback.assignedBusId,
      studentId: fallback.studentId,
    };
    savePersistedSession(nextSession);
    set({
      session: nextSession,
      activeRole: role,
      themeMode: hasManualThemeOverride()
        ? state.themeMode
        : role === 'admin'
          ? 'dark'
          : 'light',
      selectedParentStudentId:
        fallback.studentId ?? state.selectedParentStudentId,
      selectedDriverBusId:
        fallback.assignedBusId ?? state.selectedDriverBusId,
    });
  },

  logout: () => {
    const state = get();
    const s = state.session;
    savePersistedSession(null);
    if (s?.role === 'driver') {
      const busId = s.assignedBusId;
      set({
        session: null,
        drivers: state.drivers.map((d) =>
          d.id === s.userId
            ? { ...d, driverStatus: 'offline', shiftStatus: 'off_shift' }
            : d,
        ),
        buses: busId
          ? state.buses.map((b) =>
              b.id === busId
                ? { ...b, driverStatus: 'offline', speedKmh: 0, status: 'offline' }
                : b,
            )
          : state.buses,
      });
      return;
    }
    set({ session: null });
  },

  requestPasswordOtp: (emailOrPhone) => {
    const cleaned = emailOrPhone.trim();
    if (!cleaned) {
      return { ok: false, error: 'Enter your registered email or phone number.' };
    }
    const demoOtp = '123456';
    set({ otpChallenge: { emailOrPhone: cleaned.toLowerCase(), otp: demoOtp } });
    return { ok: true, demoOtp };
  },

  verifyOtpAndResetPassword: (emailOrPhone, otp, newPassword) => {
    const state = get();
    const key = emailOrPhone.trim().toLowerCase();
    if (!state.otpChallenge || state.otpChallenge.emailOrPhone !== key) {
      return { ok: false, error: 'Please request an OTP first.' };
    }
    if (otp.trim() !== state.otpChallenge.otp) {
      return { ok: false, error: 'Invalid OTP. Enter 123456 for demo mode.' };
    }
    if (newPassword.trim().length < 6) {
      return { ok: false, error: 'Password must be at least 6 characters.' };
    }
    set({
      passwordOverrides: { ...state.passwordOverrides, [key]: newPassword },
      otpChallenge: null,
    });
    return { ok: true };
  },

  setLanguage: (lang) => {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
    set({ language: lang });
  },

  toggleLanguage: () => {
    const next: Language = get().language === 'en' ? 'ta' : 'en';
    get().setLanguage(next);
  },

  setThemeMode: (mode) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
    set({ themeMode: mode });
  },

  toggleTheme: () => {
    const next: ThemeMode = get().themeMode === 'light' ? 'dark' : 'light';
    get().setThemeMode(next);
  },

  setSelectedSchoolId: (schoolId) => {
    const state = get();
    const firstSchoolBus = state.buses.find((b) => b.schoolId === schoolId);
    set({
      selectedSchoolId: schoolId,
      selectedAdminBusId: firstSchoolBus?.id ?? null,
    });
  },

  addSchool: (payload) => {
    const id = `school-${Date.now()}`;
    const newSchool: SchoolCampus = {
      ...payload,
      id,
    };
    set((state) => ({
      schools: [...state.schools, newSchool],
      selectedSchoolId: id,
      selectedAdminBusId: null,
    }));
    return { ok: true };
  },

  setActiveRole: (role) => set({ activeRole: role }),
  setSelectedParentStudent: (studentId) => {
    const state = get();
    const stu = state.students.find((s) => s.id === studentId);
    const bus = state.buses.find((b) => b.id === stu?.busId);
    const now = Date.now();
    const nextLogs =
      stu && bus
        ? [
            {
              id: `log-${now}-${stu.id}`,
              actorRole: 'parent' as const,
              actorName: stu.parentName,
              busCode: bus.code,
              studentName: stu.name,
              action: 'Viewed child live ETA & stop timeline',
              timestamp: now,
              status: 'granted' as const,
            },
            ...state.accessLogs,
          ].slice(0, 60)
        : state.accessLogs;
    set({ selectedParentStudentId: studentId, accessLogs: nextLogs, nowMs: now });
  },
  setPreviewNoActiveTrip: (val) => set({ previewNoActiveTrip: val }),
  setSelectedDriverBus: (busId) => set({ selectedDriverBusId: busId }),
  setSelectedAdminBus: (busId) => set({ selectedAdminBusId: busId }),
  setShowNaiveOverlay: (show) => set({ showNaiveOverlay: show }),
  setSelectedBillingCycle: (cycle) => set({ selectedBillingCycle: cycle }),

  startTrip: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const existingTrip = state.trips[busId];
    if (!bus || !existingTrip) return;

    const path = getActivePath(bus);
    const startTuple = path[0];
    const nextTuple = path[1] ?? startTuple;
    const startCoords: Coordinates = { lat: startTuple[1], lng: startTuple[0] };
    const nextCoords: Coordinates = { lat: nextTuple[1], lng: nextTuple[0] };
    const headingDeg = Math.round(computeBearingDeg(startCoords, nextCoords));

    const busStops = state.stops
      .filter((s) => s.busId === busId)
      .sort((a, b) => a.sequence - b.sequence);
    const firstStopId = busStops[0]?.id ?? null;

    const updatedStops = state.stops.map((stop) => {
      if (stop.busId !== busId) return stop;
      const etaMin = Math.max(2, stop.sequence * 5 + bus.delayMinutes - 2);
      return {
        ...stop,
        status:
          stop.id === firstStopId ? ('next' as const) : ('upcoming' as const),
        etaMinutes: etaMin,
        predictedEtaMinutes: etaMin,
        baselineEtaMinutes: etaMin + 2,
      };
    });

    const updatedStudents = state.students.map((stu) =>
      stu.busId === busId && stu.boardingStatus === 'waiting'
        ? { ...stu, boardingStatus: 'boarded' as BoardingStatus }
        : stu,
    );

    const newPing: GpsPing = {
      id: `ping-${now}-${busId}`,
      busId,
      busCode: bus.code,
      tripId: existingTrip.id,
      lat: startCoords.lat,
      lng: startCoords.lng,
      speedKmh: 24,
      headingDeg,
      accuracyMeters: 5,
      timestamp: now,
      source: 'simulator',
      accepted: true,
    };

    const startAlert: Alert = {
      id: `alert-start-${now}-${busId}`,
      schoolId: bus.schoolId,
      dedupeKey: `start:${busId}`,
      busId,
      busCode: bus.code,
      category: 'arrival',
      severity: 'info',
      title: `${bus.code} departed ${SCHOOL_CAMPUS.shortName}`,
      detail: `${bus.driverName} started ${bus.routeName}. Live 10s GPS active.`,
      timestamp: now,
      acknowledged: false,
    };

    const accessLog: LocationAccessLog = {
      id: `log-start-${now}-${busId}`,
      actorRole: 'driver',
      actorName: bus.driverName,
      busCode: bus.code,
      action: 'Started afternoon drop trip & telemetry stream',
      timestamp: now,
      status: 'granted',
    };

    const estDur =
      (bus.activeRouteMode === 'optimised'
        ? bus.optimisedMetrics.durationMin
        : bus.naiveMetrics.durationMin) + bus.delayMinutes;

    set({
      nowMs: now,
      stops: updatedStops,
      students: updatedStudents,
      lastRejectedJump: { ...state.lastRejectedJump, [busId]: null },
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              coordinates: startCoords,
              headingDeg,
              speedKmh: 24,
              status: resolveBusStatus(b.delayMinutes, 'in_progress'),
              driverStatus: 'active',
              lastSeenAt: now,
              lastPingAt: now,
              nextStopId: firstStopId,
              etaToDestinationMinutes: estDur,
              predictedEtaMinutes: estDur,
              baselineEtaMinutes: estDur + 3,
            }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        d.id === bus.driverId
          ? {
              ...d,
              shiftStatus: 'on_shift',
              driverStatus: 'active',
              lastSeenAt: now,
            }
          : d,
      ),
      trips: {
        ...state.trips,
        [busId]: {
          ...existingTrip,
          status: 'in_progress',
          startedAt: now,
          completedAt: null,
          currentPathIndex: 0,
          isSimulating: true,
          lastPingAt: now,
          pingCount: existingTrip.pingCount + 1,
        },
      },
      gpsPings: [newPing, ...state.gpsPings].slice(0, 60),
      alerts: upsertAlert(state.alerts, startAlert),
      accessLogs: [accessLog, ...state.accessLogs].slice(0, 60),
    });
  },

  completeTrip: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const existingTrip = state.trips[busId];
    if (!bus || !existingTrip) return;

    const path = getActivePath(bus);
    const lastTuple = path[path.length - 1];
    const finalCoords: Coordinates = { lat: lastTuple[1], lng: lastTuple[0] };

    const updatedStudents = state.students.map((stu) =>
      stu.busId === busId && stu.boardingStatus === 'boarded'
        ? { ...stu, boardingStatus: 'dropped_off' as BoardingStatus }
        : stu,
    );

    const completionAlert: Alert = {
      id: `alert-done-${now}-${busId}`,
      schoolId: bus.schoolId,
      dedupeKey: `completion:${busId}`,
      busId,
      busCode: bus.code,
      category: 'completion',
      severity: 'info',
      title: `${bus.code} completed ${bus.routeName}`,
      detail: `All stops cleared safely. Trip ended by ${bus.driverName}.`,
      timestamp: now,
      acknowledged: false,
    };

    set({
      nowMs: now,
      students: updatedStudents,
      stops: state.stops.map((s) =>
        s.busId === busId
          ? {
              ...s,
              status: 'completed',
              etaMinutes: 0,
              predictedEtaMinutes: 0,
              baselineEtaMinutes: 0,
            }
          : s,
      ),
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              coordinates: finalCoords,
              speedKmh: 0,
              status: 'at_destination',
              driverStatus: 'online',
              lastSeenAt: now,
              lastPingAt: now,
              etaToDestinationMinutes: 0,
              predictedEtaMinutes: 0,
              baselineEtaMinutes: 0,
              nextStopId: null,
            }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        d.id === bus.driverId
          ? {
              ...d,
              shiftStatus: 'standby',
              driverStatus: 'online',
              lastSeenAt: now,
            }
          : d,
      ),
      trips: {
        ...state.trips,
        [busId]: {
          ...existingTrip,
          status: 'completed',
          completedAt: now,
          currentPathIndex: Math.max(0, path.length - 1),
          isSimulating: false,
          lastPingAt: now,
        },
      },
      alerts: upsertAlert(state.alerts, completionAlert),
    });
  },

  resetTrip: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const existingTrip = state.trips[busId];
    if (!bus || !existingTrip) return;

    const path = getActivePath(bus);
    const startTuple = path[0];
    const nextTuple = path[1] ?? startTuple;
    const startCoords: Coordinates = { lat: startTuple[1], lng: startTuple[0] };
    const nextCoords: Coordinates = { lat: nextTuple[1], lng: nextTuple[0] };

    const busStops = state.stops
      .filter((s) => s.busId === busId)
      .sort((a, b) => a.sequence - b.sequence);
    const firstStopId = busStops[0]?.id ?? null;
    const baseDur =
      bus.activeRouteMode === 'optimised'
        ? bus.optimisedMetrics.durationMin
        : bus.naiveMetrics.durationMin;

    set({
      nowMs: now,
      lastRejectedJump: { ...state.lastRejectedJump, [busId]: null },
      offlineGpsQueue: state.offlineGpsQueue.filter((p) => p.busId !== busId),
      alertedGeofenceKeys: Object.fromEntries(
        Object.entries(state.alertedGeofenceKeys).filter(
          ([k]) => !k.startsWith(`${busId}::`),
        ),
      ),
      students: state.students.map((stu) =>
        stu.busId === busId ? { ...stu, boardingStatus: 'waiting' } : stu,
      ),
      stops: state.stops.map((stop) => {
        if (stop.busId !== busId) return stop;
        return {
          ...stop,
          delayMinutes: 0,
          estimatedTime: stop.scheduledTime,
          etaMinutes: stop.sequence * 5,
          predictedEtaMinutes: stop.sequence * 5,
          baselineEtaMinutes: stop.sequence * 5 + 2,
          status: stop.id === firstStopId ? 'next' : 'upcoming',
        };
      }),
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              coordinates: startCoords,
              headingDeg: Math.round(computeBearingDeg(startCoords, nextCoords)),
              speedKmh: 0,
              status: 'idle',
              driverStatus: 'online',
              delayMinutes: 0,
              lastSeenAt: now,
              lastPingAt: now,
              nextStopId: firstStopId,
              etaToDestinationMinutes: baseDur,
              predictedEtaMinutes: baseDur,
              baselineEtaMinutes: baseDur + 3,
            }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        d.id === bus.driverId
          ? {
              ...d,
              shiftStatus: 'standby',
              driverStatus: 'online',
              lastSeenAt: now,
            }
          : d,
      ),
      trips: {
        ...state.trips,
        [busId]: {
          ...existingTrip,
          status: 'not_started',
          startedAt: null,
          completedAt: null,
          currentPathIndex: 0,
          isSimulating: false,
          lastPingAt: now,
        },
      },
    });
  },

  toggleSimulation: (busId, active) => {
    const state = get();
    const trip = state.trips[busId];
    if (!trip) return;
    const nextActive = active ?? !trip.isSimulating;
    if (nextActive && trip.status === 'not_started') {
      state.startTrip(busId);
      return;
    }
    set({
      trips: {
        ...state.trips,
        [busId]: {
          ...trip,
          isSimulating: trip.status === 'completed' ? false : nextActive,
        },
      },
    });
  },

  sendGpsPing: (busId, source = 'simulator') => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return;

    if (trip.status === 'not_started') {
      if (bus.driverStatus === 'offline') return;
      state.startTrip(busId);
      return;
    }
    if (trip.status === 'completed') return;

    const path = getActivePath(bus);

    // When driver is OFFLINE during a trip, queue simulated pings locally instead of moving the live bus
    if (bus.driverStatus === 'offline') {
      const queuedForBus = state.offlineGpsQueue.filter(
        (p) => p.busId === busId,
      );
      const qIdx = Math.min(
        path.length - 1,
        trip.currentPathIndex + queuedForBus.length + 1,
      );
      const prevTuple = path[Math.max(0, qIdx - 1)] ?? path[0];
      const qTuple = path[qIdx];
      const qCoords: Coordinates = { lat: qTuple[1], lng: qTuple[0] };
      const prevQCoords: Coordinates = { lat: prevTuple[1], lng: prevTuple[0] };
      const queuedPing: GpsPing = {
        id: `ping-q-${now}-${busId}-${queuedForBus.length + 1}`,
        busId,
        busCode: bus.code,
        tripId: trip.id,
        lat: qCoords.lat,
        lng: qCoords.lng,
        speedKmh: 24 + ((qIdx * 3) % 10),
        headingDeg: Math.round(computeBearingDeg(prevQCoords, qCoords)),
        accuracyMeters: 6,
        timestamp: now,
        source: 'offline_queue',
        accepted: true,
      };
      set({
        nowMs: now,
        offlineGpsQueue: [...state.offlineGpsQueue, queuedPing],
        trips: {
          ...state.trips,
          [busId]: {
            ...trip,
            lastPingAt: now,
          },
        },
      });
      return;
    }

    const nextIndex = Math.min(path.length - 1, trip.currentPathIndex + 1);
    const prevCoords = bus.coordinates;
    const targetTuple = path[nextIndex];
    const nextCoords: Coordinates = {
      lat: targetTuple[1],
      lng: targetTuple[0],
    };

    if (nextIndex >= path.length - 1) {
      const headingDeg = Math.round(computeBearingDeg(prevCoords, nextCoords));
      const finalPing: GpsPing = {
        id: `ping-${now}-${busId}`,
        busId,
        busCode: bus.code,
        tripId: trip.id,
        lat: nextCoords.lat,
        lng: nextCoords.lng,
        speedKmh: 18,
        headingDeg,
        accuracyMeters: 4,
        timestamp: now,
        source,
        accepted: true,
      };
      set({
        gpsPings: [finalPing, ...state.gpsPings].slice(0, 60),
      });
      get().completeTrip(busId);
      return;
    }

    const lookAheadTuple = path[Math.min(path.length - 1, nextIndex + 1)];
    const lookAheadCoords: Coordinates = {
      lat: lookAheadTuple[1],
      lng: lookAheadTuple[0],
    };
    const headingDeg = Math.round(
      computeBearingDeg(nextCoords, lookAheadCoords),
    );
    const speedKmh =
      bus.speedKmh > SCHOOL_ZONE_SPEED_LIMIT_KMH
        ? 44 + ((nextIndex * 3) % 9)
        : bus.delayMinutes > DELAY_THRESHOLD_MIN
          ? 15 + ((nextIndex * 3) % 7)
          : 25 + ((nextIndex * 5) % 12);

    const progressRatio = nextIndex / Math.max(1, path.length - 1);
    const busStops = state.stops
      .filter((s) => s.busId === busId)
      .sort((a, b) => a.sequence - b.sequence);
    const completedStopCount = Math.min(
      busStops.length,
      Math.floor(progressRatio * (busStops.length + 0.65)),
    );

    const newlyCompletedStops = busStops
      .slice(0, completedStopCount)
      .filter((s) => s.status !== 'completed');
    const completedStopIds = new Set(
      busStops.slice(0, completedStopCount).map((s) => s.id),
    );
    const nextStop = busStops[completedStopCount] ?? null;

    const updatedStudents = state.students.map((stu) => {
      if (stu.busId !== busId) return stu;
      if (completedStopIds.has(stu.stopId) && stu.boardingStatus === 'boarded') {
        return { ...stu, boardingStatus: 'dropped_off' as BoardingStatus };
      }
      return stu;
    });

    const remainingSegments = Math.max(1, path.length - 1 - nextIndex);
    const etaToEnd = Math.max(2, remainingSegments * 3 + bus.delayMinutes);

    const updatedStops = state.stops.map((stop) => {
      if (stop.busId !== busId) return stop;
      if (completedStopIds.has(stop.id)) {
        return {
          ...stop,
          status: 'completed' as const,
          etaMinutes: 0,
          predictedEtaMinutes: 0,
          baselineEtaMinutes: 0,
        };
      }
      if (nextStop && stop.id === nextStop.id) {
        const distKm = haversineKm(nextCoords, stop.coordinates);
        const baselineMins = Math.max(1, Math.round((distKm / 26) * 60));
        const mins = Math.max(
          1,
          Math.round((distKm / Math.max(14, speedKmh)) * 60) +
            Math.max(0, Math.round(bus.delayMinutes / 2)),
        );
        return {
          ...stop,
          status: 'next' as const,
          etaMinutes: mins,
          predictedEtaMinutes: mins,
          baselineEtaMinutes: baselineMins,
          delayMinutes: bus.delayMinutes,
          estimatedTime: formatOffsetTime(stop.scheduledTime, bus.delayMinutes),
        };
      }
      const orderOffset = Math.max(
        1,
        stop.sequence - (nextStop?.sequence ?? completedStopCount),
      );
      const mins = Math.max(3, orderOffset * 4 + bus.delayMinutes);
      return {
        ...stop,
        status: 'upcoming' as const,
        etaMinutes: mins,
        predictedEtaMinutes: mins,
        baselineEtaMinutes: Math.max(2, orderOffset * 4),
        delayMinutes: bus.delayMinutes,
        estimatedTime: formatOffsetTime(stop.scheduledTime, bus.delayMinutes),
      };
    });

    const ping: GpsPing = {
      id: `ping-${now}-${busId}`,
      busId,
      busCode: bus.code,
      tripId: trip.id,
      lat: nextCoords.lat,
      lng: nextCoords.lng,
      speedKmh,
      headingDeg,
      accuracyMeters: 4 + (nextIndex % 4),
      timestamp: now,
      source,
      accepted: true,
    };

    let nextAlerts = state.alerts;
    newlyCompletedStops.forEach((stop) => {
      nextAlerts = upsertAlert(nextAlerts, {
        id: `alert-arr-${now}-${stop.id}`,
        schoolId: bus.schoolId,
        dedupeKey: `arrival:${busId}:${stop.id}`,
        busId,
        busCode: bus.code,
        category: 'arrival',
        severity: 'info',
        title: `${bus.code} arrived at ${stop.name}`,
        detail: nextStop
          ? `Next stop: ${nextStop.name} (${nextStop.estimatedTime}).`
          : `Final stop approach underway.`,
        timestamp: now,
        acknowledged: false,
      });
    });

    set({
      nowMs: now,
      students: updatedStudents,
      stops: updatedStops,
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              coordinates: nextCoords,
              headingDeg,
              speedKmh,
              status: resolveBusStatus(b.delayMinutes, 'in_progress'),
              driverStatus: 'active',
              lastSeenAt: now,
              lastPingAt: now,
              nextStopId: nextStop?.id ?? null,
              etaToDestinationMinutes: etaToEnd,
              predictedEtaMinutes: etaToEnd,
              baselineEtaMinutes: Math.max(2, remainingSegments * 3),
            }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        d.id === bus.driverId
          ? { ...d, driverStatus: 'active', lastSeenAt: now }
          : d,
      ),
      trips: {
        ...state.trips,
        [busId]: {
          ...trip,
          currentPathIndex: nextIndex,
          lastPingAt: now,
          pingCount: trip.pingCount + 1,
        },
      },
      gpsPings: [ping, ...state.gpsPings].slice(0, 60),
      alerts: nextAlerts,
    });

    get().evaluateBusGeofences(busId, nextCoords, {
      allowSchoolGate: nextIndex > 1 || trip.pingCount > 1,
      syncToFirestore:
        state.session?.role === 'driver' || state.session?.role === 'admin',
    });
  },

  advanceStop: (busId) => {
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return;
    if (trip.status === 'not_started') {
      state.startTrip(busId);
      return;
    }

    const busStops = state.stops
      .filter((s) => s.busId === busId)
      .sort((a, b) => a.sequence - b.sequence);
    const currentNextIdx = busStops.findIndex((s) => s.status === 'next');
    if (currentNextIdx === -1) {
      state.completeTrip(busId);
      return;
    }

    const completedStop = busStops[currentNextIdx];
    const upcomingStop = busStops[currentNextIdx + 1] ?? null;
    const now = Date.now();

    const updatedStudents = state.students.map((stu) =>
      stu.stopId === completedStop.id && stu.boardingStatus === 'boarded'
        ? { ...stu, boardingStatus: 'dropped_off' as BoardingStatus }
        : stu,
    );

    const updatedStops = state.stops.map((s) => {
      if (s.busId !== busId) return s;
      if (s.id === completedStop.id) {
        return {
          ...s,
          status: 'completed' as const,
          etaMinutes: 0,
          predictedEtaMinutes: 0,
          baselineEtaMinutes: 0,
        };
      }
      if (upcomingStop && s.id === upcomingStop.id) {
        const nextEta = Math.max(2, s.etaMinutes - 3);
        return {
          ...s,
          status: 'next' as const,
          etaMinutes: nextEta,
          predictedEtaMinutes: nextEta,
        };
      }
      return s;
    });

    const path = getActivePath(bus);
    const approxPathIdx = Math.min(
      path.length - 2,
      Math.max(
        trip.currentPathIndex,
        Math.round(
          ((currentNextIdx + 1) / (busStops.length + 1)) * (path.length - 1),
        ),
      ),
    );
    const newCoords = completedStop.coordinates;

    const ping: GpsPing = {
      id: `ping-stop-${now}-${busId}`,
      busId,
      busCode: bus.code,
      tripId: trip.id,
      lat: newCoords.lat,
      lng: newCoords.lng,
      speedKmh: 22,
      headingDeg: bus.headingDeg,
      accuracyMeters: 5,
      timestamp: now,
      source: 'manual',
      accepted: true,
    };

    const arrivalAlert: Alert = {
      id: `alert-arr-${now}-${completedStop.id}`,
      schoolId: bus.schoolId,
      dedupeKey: `arrival:${busId}:${completedStop.id}`,
      busId,
      busCode: bus.code,
      category: 'arrival',
      severity: 'info',
      title: `${bus.code} completed ${completedStop.name}`,
      detail: upcomingStop
        ? `Heading to ${upcomingStop.name} (${upcomingStop.scheduledTime}).`
        : 'All stops completed — ready to end trip.',
      timestamp: now,
      acknowledged: false,
    };

    const remainingEta = Math.max(
      4,
      (busStops.length - currentNextIdx) * 4 + bus.delayMinutes,
    );

    set({
      nowMs: now,
      students: updatedStudents,
      stops: updatedStops,
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              coordinates: newCoords,
              speedKmh: 22,
              status: resolveBusStatus(b.delayMinutes, 'in_progress'),
              driverStatus: 'active',
              lastSeenAt: now,
              lastPingAt: now,
              nextStopId: upcomingStop?.id ?? null,
              etaToDestinationMinutes: remainingEta,
              predictedEtaMinutes: remainingEta,
            }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        d.id === bus.driverId
          ? { ...d, driverStatus: 'active', lastSeenAt: now }
          : d,
      ),
      trips: {
        ...state.trips,
        [busId]: {
          ...trip,
          currentPathIndex: approxPathIdx,
          lastPingAt: now,
          pingCount: trip.pingCount + 1,
        },
      },
      gpsPings: [ping, ...state.gpsPings].slice(0, 60),
      alerts: upsertAlert(state.alerts, arrivalAlert),
    });
  },

  setStudentBoardingStatus: (studentId, status) =>
    set((state) => {
      const target = state.students.find((s) => s.id === studentId);
      if (!target) return state;
      const now = Date.now();
      const stopName =
        state.stops.find((st) => st.id === target.stopId)?.name ?? 'Route Stop';
      const bus = state.buses.find((b) => b.id === target.busId);
      const nextLog: AttendanceLogRecord = {
        id: `att-local-${now}-${studentId}`,
        studentId: target.id,
        studentName: target.name,
        busId: target.busId,
        stopName,
        status,
        markedBy: state.session?.userId ?? bus?.driverId ?? 'driver',
        markedByName: bus?.driverName ?? state.session?.name ?? 'Driver',
        timestamp: now,
        date: new Date(now).toISOString().slice(0, 10),
        source: 'manual',
      };
      return {
        students: state.students.map((s) =>
          s.id === studentId
            ? {
                ...s,
                boardingStatus: status,
                lastAttendanceAt: now,
                lastAttendanceStop: stopName,
              }
            : s,
        ),
        attendanceLogs: [nextLog, ...state.attendanceLogs].slice(0, 120),
      };
    }),

  toggleStudentBoarding: (studentId) => {
    const state = get();
    const target = state.students.find((s) => s.id === studentId);
    if (!target) return;
    const nextStatus: BoardingStatus =
      target.boardingStatus === 'waiting'
        ? 'boarded'
        : target.boardingStatus === 'boarded'
          ? 'dropped_off'
          : 'waiting';
    state.setStudentBoardingStatus(studentId, nextStatus);
  },

  injectDelay: (busId, extraMinutes) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return;

    const nextDelay = Math.max(0, bus.delayMinutes + extraMinutes);
    const nextAlerts =
      nextDelay > DELAY_THRESHOLD_MIN
        ? upsertAlert(state.alerts, {
            id: `alert-delay-${now}-${busId}`,
            schoolId: bus.schoolId,
            dedupeKey: `delay:${busId}`,
            busId,
            busCode: bus.code,
            category: 'delay',
            severity: 'warning',
            title: `${bus.code} Delayed >5 min (+${nextDelay} mins)`,
            detail: `Traffic congestion reported on ${bus.routeName}. Updated ETAs pushed to parents.`,
            timestamp: now,
            acknowledged: false,
          })
        : state.alerts;

    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              delayMinutes: nextDelay,
              etaToDestinationMinutes: b.etaToDestinationMinutes + extraMinutes,
              predictedEtaMinutes: b.predictedEtaMinutes + extraMinutes,
              status:
                now - b.lastPingAt > STALE_THRESHOLD_MS
                  ? 'offline'
                  : resolveBusStatus(nextDelay, trip.status),
            }
          : b,
      ),
      stops: state.stops.map((s) =>
        s.busId === busId && s.status !== 'completed'
          ? {
              ...s,
              delayMinutes: nextDelay,
              etaMinutes: s.etaMinutes + extraMinutes,
              predictedEtaMinutes: s.predictedEtaMinutes + extraMinutes,
              estimatedTime: formatOffsetTime(s.scheduledTime, nextDelay),
            }
          : s,
      ),
      alerts: nextAlerts,
    });
  },

  clearDelay: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return;

    const prevDelay = bus.delayMinutes;
    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              delayMinutes: 0,
              etaToDestinationMinutes: Math.max(
                2,
                b.etaToDestinationMinutes - prevDelay,
              ),
              predictedEtaMinutes: Math.max(
                2,
                b.predictedEtaMinutes - prevDelay,
              ),
              status:
                now - b.lastPingAt > STALE_THRESHOLD_MS
                  ? 'offline'
                  : resolveBusStatus(0, trip.status),
            }
          : b,
      ),
      stops: state.stops.map((s) =>
        s.busId === busId && s.status !== 'completed'
          ? {
              ...s,
              delayMinutes: 0,
              etaMinutes: Math.max(1, s.etaMinutes - prevDelay),
              predictedEtaMinutes: Math.max(
                1,
                s.predictedEtaMinutes - prevDelay,
              ),
              estimatedTime: s.scheduledTime,
            }
          : s,
      ),
    });
  },

  simulateStaleGps: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return;

    const staleTime = now - 95_000;
    const staleAlert: Alert = {
      id: `alert-stale-${now}-${busId}`,
      schoolId: bus.schoolId,
      dedupeKey: `stale:${busId}`,
      busId,
      busCode: bus.code,
      category: 'stale',
      severity: 'error',
      title: `Stale GPS telemetry on ${bus.code}`,
      detail: `No GPS packet received for > 45s on ${bus.routeName}. Fallback ETA active.`,
      timestamp: now,
      acknowledged: false,
    };

    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              lastPingAt: staleTime,
              lastSeenAt: staleTime,
              driverStatus: 'stale',
              speedKmh: 0,
              status: 'offline',
            }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        d.id === bus.driverId
          ? { ...d, driverStatus: 'stale', lastSeenAt: staleTime }
          : d,
      ),
      trips: {
        ...state.trips,
        [busId]: { ...trip, isSimulating: false, lastPingAt: staleTime },
      },
      alerts: upsertAlert(state.alerts, staleAlert),
    });
  },

  simulateGoOffline: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return;

    const offlineAlert: Alert = {
      id: `alert-offline-${now}-${busId}`,
      schoolId: bus.schoolId,
      dedupeKey: `offline:${busId}`,
      busId,
      busCode: bus.code,
      category: 'stale',
      severity: 'warning',
      title: `Driver offline on ${bus.code}`,
      detail: `${bus.driverName} lost connectivity. Queuing local 10s GPS pings & showing fallback ETA.`,
      timestamp: now,
      acknowledged: false,
    };

    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        b.id === busId
          ? { ...b, driverStatus: 'offline', speedKmh: 0, status: 'offline' }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        d.id === bus.driverId
          ? { ...d, driverStatus: 'offline', shiftStatus: 'off_shift' }
          : d,
      ),
      alerts: upsertAlert(state.alerts, offlineAlert),
    });
  },

  reconnectAndSync: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return { syncedCount: 0 };

    const queuedForBus = state.offlineGpsQueue
      .filter((p) => p.busId === busId)
      .sort((a, b) => a.timestamp - b.timestamp);
    const remainingQueue = state.offlineGpsQueue.filter(
      (p) => p.busId !== busId,
    );

    const path = getActivePath(bus);
    const newestQueued = queuedForBus[queuedForBus.length - 1];
    // Never overwrite a newer live position if one already exists
    const shouldAdvancePosition =
      Boolean(newestQueued) && newestQueued.timestamp > bus.lastSeenAt;

    const nextIdx = shouldAdvancePosition
      ? Math.min(path.length - 2, trip.currentPathIndex + queuedForBus.length)
      : trip.currentPathIndex;
    const nextCoords: Coordinates =
      shouldAdvancePosition && newestQueued
        ? { lat: newestQueued.lat, lng: newestQueued.lng }
        : bus.coordinates;
    const nextPresence: DriverPresenceStatus =
      trip.status === 'in_progress' ? 'active' : 'online';

    const mergedPings = [...queuedForBus.slice().reverse(), ...state.gpsPings]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 60);

    const syncLog: LocationAccessLog = {
      id: `log-sync-${now}-${busId}`,
      actorRole: 'driver',
      actorName: bus.driverName,
      busCode: bus.code,
      action:
        queuedForBus.length > 0
          ? `Reconnected & synced ${queuedForBus.length} offline GPS pings to history`
          : 'Driver reconnected online',
      timestamp: now,
      status: 'granted',
    };

    set({
      nowMs: now,
      offlineGpsQueue: remainingQueue,
      gpsPings: mergedPings,
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              coordinates: nextCoords,
              driverStatus: nextPresence,
              lastSeenAt: now,
              lastPingAt: now,
              speedKmh: trip.status === 'in_progress' ? 26 : 0,
              status: resolveBusStatus(b.delayMinutes, trip.status),
            }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        d.id === bus.driverId
          ? {
              ...d,
              driverStatus: nextPresence,
              lastSeenAt: now,
              shiftStatus:
                trip.status === 'in_progress' ? 'on_shift' : 'standby',
            }
          : d,
      ),
      trips: {
        ...state.trips,
        [busId]: {
          ...trip,
          currentPathIndex: nextIdx,
          lastPingAt: now,
          pingCount: trip.pingCount + queuedForBus.length,
        },
      },
      accessLogs: [syncLog, ...state.accessLogs].slice(0, 60),
    });

    return { syncedCount: queuedForBus.length };
  },

  setDriverConnectivity: (busId, status) => {
    const state = get();
    const trip = state.trips[busId];
    if (status === 'offline') {
      state.simulateGoOffline(busId);
      return;
    }
    if (status === 'stale') {
      state.simulateStaleGps(busId);
      return;
    }
    if (status === 'active' && trip?.status === 'not_started') {
      state.startTrip(busId);
      return;
    }
    if (status === 'online' && trip?.status === 'in_progress') {
      state.toggleSimulation(busId, false);
    }
    state.reconnectAndSync(busId);
  },

  simulateImpossibleGpsJump: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return;

    const bogusCoords: Coordinates = {
      lat: Number((bus.coordinates.lat + 0.34).toFixed(4)),
      lng: Number((bus.coordinates.lng + 0.31).toFixed(4)),
    };
    const distanceKm = haversineKm(bus.coordinates, bogusCoords);
    const elapsedSec = Math.max(
      1,
      Math.round((now - bus.lastPingAt) / 1000),
    );
    const impliedSpeedKmh = Math.round((distanceKm / elapsedSec) * 3600);

    if (
      distanceKm <= MAX_PLAUSIBLE_JUMP_KM &&
      impliedSpeedKmh <= MAX_PLAUSIBLE_SPEED_KMH
    ) {
      return;
    }

    const rejectionReason = `Rejected ${distanceKm.toFixed(1)} km jump in ${elapsedSec}s (${impliedSpeedKmh.toLocaleString()} km/h > ${MAX_PLAUSIBLE_SPEED_KMH} km/h limit)`;

    const rejectedPing: GpsPing = {
      id: `ping-jump-${now}-${busId}`,
      busId,
      busCode: bus.code,
      tripId: trip.id,
      lat: bogusCoords.lat,
      lng: bogusCoords.lng,
      speedKmh: impliedSpeedKmh,
      headingDeg: bus.headingDeg,
      accuracyMeters: 850,
      timestamp: now,
      source: 'jump_test',
      accepted: false,
      rejectionReason,
    };

    const anomalyAlert: Alert = {
      id: `alert-jump-${now}-${busId}`,
      schoolId: bus.schoolId,
      dedupeKey: `jump:${busId}`,
      busId,
      busCode: bus.code,
      category: 'anomaly',
      severity: 'error',
      title: `Impossible GPS jump rejected on ${bus.code}`,
      detail: `${rejectionReason}. Retained last valid position (${bus.coordinates.lat.toFixed(4)}, ${bus.coordinates.lng.toFixed(4)}).`,
      timestamp: now,
      acknowledged: false,
    };

    const accessLog: LocationAccessLog = {
      id: `log-jump-${now}-${busId}`,
      actorRole: 'system',
      actorName: 'Telemetry Sanitizer',
      busCode: bus.code,
      action: rejectionReason,
      timestamp: now,
      status: 'blocked',
    };

    set({
      nowMs: now,
      gpsPings: [rejectedPing, ...state.gpsPings].slice(0, 60),
      alerts: upsertAlert(state.alerts, anomalyAlert),
      accessLogs: [accessLog, ...state.accessLogs].slice(0, 60),
      lastRejectedJump: {
        ...state.lastRejectedJump,
        [busId]: {
          busId,
          busCode: bus.code,
          distanceKm: Number(distanceKm.toFixed(1)),
          impliedSpeedKmh,
          rejectedCoords: bogusCoords,
          keptCoords: bus.coordinates,
          timestamp: now,
        },
      },
    });
  },

  dismissJumpNotice: (busId) =>
    set((state) => ({
      lastRejectedJump: { ...state.lastRejectedJump, [busId]: null },
    })),

  approveOptimisedRoute: (busId) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    const trip = state.trips[busId];
    if (!bus || !trip) return;

    const timeSaved = Math.max(
      0,
      bus.naiveMetrics.durationMin - bus.optimisedMetrics.durationMin,
    );
    const distSaved = (
      bus.naiveMetrics.distanceKm - bus.optimisedMetrics.distanceKm
    ).toFixed(1);
    const nextDelay = Math.max(0, bus.delayMinutes - Math.min(6, timeSaved));
    const clampedIdx = Math.min(
      bus.optimisedPath.length - 1,
      trip.currentPathIndex,
    );
    const coordsTuple = bus.optimisedPath[clampedIdx];
    const nextCoords: Coordinates = {
      lat: coordsTuple[1],
      lng: coordsTuple[0],
    };

    const routeAlert: Alert = {
      id: `alert-approve-${now}-${busId}`,
      schoolId: bus.schoolId,
      dedupeKey: `route:${busId}`,
      busId,
      busCode: bus.code,
      category: 'route',
      severity: 'info',
      title: `OR-Tools route approved for ${bus.code}`,
      detail: `Applied optimised sequence: saved ${distSaved} km and ${timeSaved} mins.`,
      timestamp: now,
      acknowledged: false,
    };

    const accessLog: LocationAccessLog = {
      id: `log-route-${now}-${busId}`,
      actorRole: 'admin',
      actorName: state.session?.name ?? 'Transport Ops Admin',
      busCode: bus.code,
      action: `Approved & pushed OR-Tools route (-${distSaved} km)`,
      timestamp: now,
      status: 'granted',
    };

    const nextEta = Math.max(3, bus.etaToDestinationMinutes - timeSaved);

    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              activeRouteMode: 'optimised',
              approvalStatus: 'approved',
              delayMinutes: nextDelay,
              coordinates: nextCoords,
              etaToDestinationMinutes: nextEta,
              predictedEtaMinutes: nextEta,
              status:
                now - b.lastPingAt > STALE_THRESHOLD_MS
                  ? 'offline'
                  : resolveBusStatus(nextDelay, trip.status),
            }
          : b,
      ),
      stops: state.stops.map((s) =>
        s.busId === busId
          ? {
              ...s,
              sequence: s.optimisedSequence,
              delayMinutes: s.status === 'completed' ? s.delayMinutes : nextDelay,
              etaMinutes:
                s.status === 'completed'
                  ? 0
                  : Math.max(1, s.etaMinutes - Math.min(5, timeSaved)),
              predictedEtaMinutes:
                s.status === 'completed'
                  ? 0
                  : Math.max(1, s.predictedEtaMinutes - Math.min(5, timeSaved)),
              estimatedTime:
                s.status === 'completed'
                  ? s.estimatedTime
                  : formatOffsetTime(s.scheduledTime, nextDelay),
            }
          : s,
      ),
      trips: {
        ...state.trips,
        [busId]: { ...trip, currentPathIndex: clampedIdx },
      },
      alerts: upsertAlert(state.alerts, routeAlert),
      accessLogs: [accessLog, ...state.accessLogs].slice(0, 60),
    });
  },

  rejectOptimisedRoute: (busId) =>
    set((state) => ({
      buses: state.buses.map((b) =>
        b.id === busId
          ? { ...b, activeRouteMode: 'naive', approvalStatus: 'rejected' }
          : b,
      ),
    })),

  addRouteStop: ({ busId, name, landmark, stopKind, scheduledTime, coordinates }) => {
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    if (!bus) return { ok: false, error: 'Bus not found.' };

    const existingStops = state.stops.filter((s) => s.busId === busId);
    const nextSeq = existingStops.length + 1;
    const stopId = `stop-${Date.now()}`;

    const newStop: Stop = {
      id: stopId,
      schoolId: bus.schoolId,
      busId,
      name: name.trim(),
      landmark: landmark.trim(),
      stopKind,
      sequence: nextSeq,
      optimisedSequence: nextSeq,
      coordinates,
      scheduledTime,
      estimatedTime: scheduledTime,
      baselineEtaMinutes: nextSeq * 5 + 2,
      predictedEtaMinutes: nextSeq * 5,
      etaMinutes: nextSeq * 5,
      delayMinutes: bus.delayMinutes,
      status: 'upcoming',
      studentIds: [],
      distanceFromPrevKm: 1.5,
    };

    const tuple: LngLatTuple = [coordinates.lng, coordinates.lat];
    set({
      stops: [...state.stops, newStop],
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              naivePath: [...b.naivePath, tuple],
              optimisedPath: [...b.optimisedPath, tuple],
            }
          : b,
      ),
    });
    return { ok: true };
  },

  updateStopDetails: (stopId, patch) =>
    set((state) => ({
      stops: state.stops.map((s) =>
        s.id === stopId
          ? {
              ...s,
              ...patch,
              estimatedTime: patch.scheduledTime ?? s.estimatedTime,
            }
          : s,
      ),
    })),

  updateBusRouteName: (busId, routeName) =>
    set((state) => ({
      buses: state.buses.map((b) =>
        b.id === busId ? { ...b, routeName: routeName.trim() } : b,
      ),
    })),

  assignUnassignedStop: (unassignedId, busId) => {
    const state = get();
    const pendingStop = state.unassignedStops.find((u) => u.id === unassignedId);
    const bus = state.buses.find((b) => b.id === busId);
    if (!pendingStop || !bus) {
      return { ok: false, error: 'Stop or target bus not found.' };
    }
    const assigned = getAssignedCountForBus(state.students, bus.id);
    if (assigned + pendingStop.pendingStudents > bus.capacity) {
      return {
        ok: false,
        error: `${bus.code} only has ${bus.capacity - assigned} free seats for ${pendingStop.pendingStudents} waiting students.`,
      };
    }

    const existingStops = state.stops.filter((s) => s.busId === busId);
    const nextSeq = existingStops.length + 1;
    const stopCoords: Coordinates = {
      lat: Number((bus.coordinates.lat + 0.0045).toFixed(4)),
      lng: Number((bus.coordinates.lng + 0.0055).toFixed(4)),
    };
    const newStop: Stop = {
      id: `stop-un-${Date.now()}`,
      schoolId: bus.schoolId,
      busId,
      name: pendingStop.name,
      landmark: pendingStop.area,
      stopKind: 'dropoff',
      sequence: nextSeq,
      optimisedSequence: nextSeq,
      coordinates: stopCoords,
      scheduledTime: '03:48 PM',
      estimatedTime: '03:48 PM',
      baselineEtaMinutes: 22,
      predictedEtaMinutes: 19,
      etaMinutes: 19,
      delayMinutes: bus.delayMinutes,
      status: 'upcoming',
      studentIds: [],
      distanceFromPrevKm: 1.6,
    };

    set({
      stops: [...state.stops, newStop],
      unassignedStops: state.unassignedStops.filter((u) => u.id !== unassignedId),
    });
    return { ok: true };
  },

  addDriver: (payload) => {
    const state = get();
    const now = Date.now();
    const id = `drv-${now}`;
    const newDriver: Driver = {
      ...payload,
      id,
      schoolId: payload.schoolId ?? state.selectedSchoolId,
      driverStatus:
        payload.driverStatus ?? (payload.assignedBusId ? 'online' : 'offline'),
      lastSeenAt: payload.lastSeenAt ?? now,
    };
    let nextBuses = state.buses;
    if (payload.assignedBusId) {
      nextBuses = state.buses.map((b) =>
        b.id === payload.assignedBusId
          ? {
              ...b,
              driverId: id,
              driverName: payload.name,
              driverPhone: payload.phone,
            }
          : b,
      );
    }
    set({
      drivers: [
        newDriver,
        ...state.drivers.map((d) =>
          payload.assignedBusId && d.assignedBusId === payload.assignedBusId
            ? { ...d, assignedBusId: null }
            : d,
        ),
      ],
      buses: nextBuses,
    });
    return { ok: true };
  },

  updateDriver: (driverId, patch) =>
    set((state) => {
      const updatedDrivers = state.drivers.map((d) =>
        d.id === driverId ? { ...d, ...patch } : d,
      );
      const target = updatedDrivers.find((d) => d.id === driverId);
      const updatedBuses = state.buses.map((b) =>
        b.driverId === driverId && target
          ? { ...b, driverName: target.name, driverPhone: target.phone }
          : b,
      );
      return { drivers: updatedDrivers, buses: updatedBuses };
    }),

  toggleDriverAvailability: (driverId) =>
    set((state) => ({
      drivers: state.drivers.map((d) =>
        d.id === driverId
          ? {
              ...d,
              available: !d.available,
              shiftStatus: !d.available ? 'standby' : 'off_shift',
            }
          : d,
      ),
    })),

  assignDriverToBus: (driverId, busId) => {
    const state = get();
    const driver = state.drivers.find((d) => d.id === driverId);
    if (!driver) return { ok: false, error: 'Driver not found.' };

    const updatedDrivers = state.drivers.map((d) => {
      if (d.id === driverId) {
        return {
          ...d,
          assignedBusId: busId,
          shiftStatus: busId ? ('on_shift' as const) : ('off_shift' as const),
        };
      }
      if (busId && d.assignedBusId === busId) {
        return { ...d, assignedBusId: null, shiftStatus: 'standby' as const };
      }
      return d;
    });

    const updatedBuses = state.buses.map((b) => {
      if (busId && b.id === busId) {
        return {
          ...b,
          driverId: driver.id,
          driverName: driver.name,
          driverPhone: driver.phone,
        };
      }
      if (b.driverId === driverId && b.id !== busId) {
        return { ...b, driverId: '', driverName: 'Unassigned', driverPhone: '—' };
      }
      return b;
    });

    set({ drivers: updatedDrivers, buses: updatedBuses });
    return { ok: true };
  },

  addStudent: (payload) => {
    const state = get();
    const bus = state.buses.find((b) => b.id === payload.busId);
    if (!bus) {
      return { ok: false, error: 'Selected bus not found.' };
    }
    const assigned = getAssignedCountForBus(state.students, bus.id);
    if (assigned >= bus.capacity) {
      return {
        ok: false,
        error: `${bus.code} is at full capacity (${assigned}/${bus.capacity} seats).`,
      };
    }

    const now = Date.now();
    const chosenSeat =
      payload.seatNumber ??
      findNextAvailableSeat(state.students, bus.id, bus.capacity);
    if (!chosenSeat || chosenSeat < 1 || chosenSeat > bus.capacity) {
      return {
        ok: false,
        error: `No valid empty seat available on ${bus.code}.`,
      };
    }
    const seatTaken = state.students.some(
      (s) => s.busId === bus.id && s.seatNumber === chosenSeat,
    );
    if (seatTaken) {
      return {
        ok: false,
        error: `Seat #${chosenSeat} on ${bus.code} is already occupied.`,
      };
    }

    const newId = `stu-${now}`;
    const newStudent: Student = {
      ...payload,
      id: newId,
      schoolId: payload.schoolId ?? bus.schoolId,
      seatNumber: chosenSeat,
      boardingStatus: 'waiting',
      avatarColor: AVATAR_COLORS[state.students.length % AVATAR_COLORS.length],
    };

    const newPayment: PaymentRecord = {
      id: `inv-${now}`,
      schoolId: bus.schoolId,
      receiptId: `RCP-VNPS-2026-${String(1010 + state.payments.length)}`,
      studentId: newId,
      studentName: newStudent.name,
      parentName: newStudent.parentName,
      busId: bus.id,
      busCode: bus.code,
      monthKey: '2026-12',
      billingPeriod: 'Dec 2026',
      cycle: 'monthly',
      amountInr: FEE_PLANS.monthly.totalInr,
      status: 'pending',
      transactionId: 'Pending Checkout',
      paidAt: null,
      dueDate: '25 Dec 2026',
    };

    const logEntry: LocationAccessLog = {
      id: `log-add-${now}`,
      actorRole: 'admin',
      actorName: state.session?.name ?? 'Transport Ops Admin',
      busCode: bus.code,
      studentName: newStudent.name,
      action: `Registered & allocated seat #${assigned + 1}/${bus.capacity}`,
      timestamp: now,
      status: 'granted',
    };

    set({
      students: [newStudent, ...state.students],
      payments: [newPayment, ...state.payments],
      stops: state.stops.map((s) =>
        s.id === payload.stopId
          ? { ...s, studentIds: [...s.studentIds, newId] }
          : s,
      ),
      accessLogs: [logEntry, ...state.accessLogs].slice(0, 60),
    });

    return { ok: true };
  },

  updateStudent: (studentId, patch) =>
    set((state) => ({
      students: state.students.map((s) =>
        s.id === studentId ? { ...s, ...patch } : s,
      ),
    })),

  removeStudent: (studentId) =>
    set((state) => ({
      students: state.students.filter((s) => s.id !== studentId),
      stops: state.stops.map((stop) => ({
        ...stop,
        studentIds: stop.studentIds.filter((id) => id !== studentId),
      })),
    })),

  allocateStudentSeat: (studentId, targetBusId, targetStopId, seatNumber) => {
    const state = get();
    const student = state.students.find((s) => s.id === studentId);
    const targetBus = state.buses.find((b) => b.id === targetBusId);
    if (!student || !targetBus) {
      return { ok: false, error: 'Student or target bus not found.' };
    }

    const isChangingBus = student.busId !== targetBusId;
    const targetAssigned = getAssignedCountForBus(state.students, targetBusId);
    if (isChangingBus && targetAssigned >= targetBus.capacity) {
      return {
        ok: false,
        error: `Seat allocation blocked: ${targetBus.code} has 0 remaining seats (${targetAssigned}/${targetBus.capacity}).`,
      };
    }

    const resolvedSeat =
      seatNumber ??
      (!isChangingBus && student.seatNumber ? student.seatNumber : null) ??
      findNextAvailableSeat(
        state.students,
        targetBusId,
        targetBus.capacity,
        studentId,
      );
    if (
      !resolvedSeat ||
      resolvedSeat < 1 ||
      resolvedSeat > targetBus.capacity
    ) {
      return {
        ok: false,
        error: `No valid empty seat available on ${targetBus.code}.`,
      };
    }
    const occupiedByOther = state.students.find(
      (s) =>
        s.busId === targetBusId &&
        s.seatNumber === resolvedSeat &&
        s.id !== studentId,
    );
    if (occupiedByOther) {
      return {
        ok: false,
        error: `Seat #${resolvedSeat} on ${targetBus.code} is already assigned to ${occupiedByOther.name}.`,
      };
    }

    const now = Date.now();
    const targetStop = state.stops.find((s) => s.id === targetStopId);
    const logEntry: LocationAccessLog = {
      id: `log-seat-${now}-${studentId}`,
      actorRole: 'admin',
      actorName: state.session?.name ?? 'Transport Ops Admin',
      busCode: targetBus.code,
      studentName: student.name,
      action: `Allocated Seat #${resolvedSeat} on ${targetBus.code}`,
      timestamp: now,
      status: 'granted',
    };

    set({
      students: state.students.map((s) =>
        s.id === studentId
          ? {
              ...s,
              busId: targetBusId,
              stopId: targetStopId,
              seatNumber: resolvedSeat,
              dropoffCoordinates: targetStop?.coordinates ?? s.dropoffCoordinates,
            }
          : s,
      ),
      stops: state.stops.map((stop) => {
        const cleaned = stop.studentIds.filter((id) => id !== studentId);
        return stop.id === targetStopId
          ? { ...stop, studentIds: [...cleaned, studentId] }
          : { ...stop, studentIds: cleaned };
      }),
      accessLogs: [logEntry, ...state.accessLogs].slice(0, 60),
    });
    return { ok: true };
  },

  updateBusCapacity: (busId, capacity) => {
    const state = get();
    const assigned = getAssignedCountForBus(state.students, busId);
    if (capacity < assigned) {
      return {
        ok: false,
        error: `Cannot reduce capacity below assigned students (${assigned}).`,
      };
    }
    set({
      buses: state.buses.map((b) => (b.id === busId ? { ...b, capacity } : b)),
    });
    return { ok: true };
  },

  simulateOverspeed: (busId, speedKmh = 52) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    if (!bus) return;

    const existingSafety = state.safetyRecords.find((r) => r.busId === busId);
    const nextOverspeed = (existingSafety?.overspeedEvents ?? 0) + 1;
    const nextHarsh = existingSafety?.harshBrakingCount ?? 0;
    const nextDev = existingSafety?.routeDeviations ?? 0;
    const nextScore = computeDriverSafetyScore(
      nextOverspeed,
      nextHarsh,
      nextDev,
    );

    const updatedSafety = existingSafety
      ? state.safetyRecords.map((r) =>
          r.busId === busId
            ? {
                ...r,
                overspeedEvents: nextOverspeed,
                maxRecordedSpeedKmh: Math.max(r.maxRecordedSpeedKmh, speedKmh),
                safetyScore: nextScore,
                lastEventAt: now,
                lastEventNote: `Simulated school-zone overspeed (${speedKmh} km/h > ${SCHOOL_ZONE_SPEED_LIMIT_KMH} km/h limit)`,
              }
            : r,
        )
      : [
          {
            driverId: bus.driverId,
            busId: bus.id,
            schoolId: bus.schoolId,
            overspeedEvents: 1,
            harshBrakingCount: 0,
            routeDeviations: 0,
            maxRecordedSpeedKmh: speedKmh,
            safetyScore: nextScore,
            lastEventAt: now,
            lastEventNote: `Simulated school-zone overspeed (${speedKmh} km/h)`,
          },
          ...state.safetyRecords,
        ];

    const overspeedAlert: Alert = {
      id: `alert-speed-${now}-${busId}`,
      schoolId: bus.schoolId,
      dedupeKey: `overspeed:${busId}`,
      busId,
      busCode: bus.code,
      category: 'overspeed',
      severity: 'error',
      title: `Overspeed Alert on ${bus.code} (${speedKmh} km/h)`,
      detail: `${bus.driverName} exceeded ${SCHOOL_ZONE_SPEED_LIMIT_KMH} km/h school zone limit (Simulated Demo Data).`,
      timestamp: now,
      acknowledged: false,
    };

    const accessLog: LocationAccessLog = {
      id: `log-speed-${now}-${busId}`,
      actorRole: 'system',
      actorName: 'School Zone Telemetry',
      busCode: bus.code,
      action: `Overspeed Alert flagged (${speedKmh} km/h > 40 km/h)`,
      timestamp: now,
      status: 'blocked',
    };

    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        b.id === busId ? { ...b, speedKmh, lastSeenAt: now } : b,
      ),
      safetyRecords: updatedSafety,
      alerts: upsertAlert(state.alerts, overspeedAlert),
      accessLogs: [accessLog, ...state.accessLogs].slice(0, 60),
    });
  },

  clearBusOverspeed: (busId) => {
    const now = Date.now();
    const state = get();
    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        b.id === busId
          ? {
              ...b,
              speedKmh:
                b.status === 'offline' || b.status === 'idle' ? 0 : 28,
            }
          : b,
      ),
      alerts: state.alerts.filter((a) => a.dedupeKey !== `overspeed:${busId}`),
    });
  },

  logDriverSafetyEvent: (busId, kind) => {
    if (kind === 'overspeed') {
      get().simulateOverspeed(busId, 51);
      return;
    }
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    if (!bus) return;
    const note =
      kind === 'harsh_braking'
        ? 'Sudden deceleration > 0.45g logged (Simulated Demo Data)'
        : 'Off-corridor deviation > 180m logged (Simulated Demo Data)';

    const existing = state.safetyRecords.find((r) => r.busId === busId);
    const updatedSafety = existing
      ? state.safetyRecords.map((r) => {
          if (r.busId !== busId) return r;
          const nextHarsh =
            r.harshBrakingCount + (kind === 'harsh_braking' ? 1 : 0);
          const nextDev = r.routeDeviations + (kind === 'deviation' ? 1 : 0);
          return {
            ...r,
            harshBrakingCount: nextHarsh,
            routeDeviations: nextDev,
            safetyScore: computeDriverSafetyScore(
              r.overspeedEvents,
              nextHarsh,
              nextDev,
            ),
            lastEventAt: now,
            lastEventNote: note,
          };
        })
      : state.safetyRecords;

    let nextAlerts = state.alerts;
    if (kind === 'deviation') {
      nextAlerts = upsertAlert(nextAlerts, {
        id: `alert-dev-${now}-${bus.id}`,
        schoolId: bus.schoolId,
        dedupeKey: `deviation:${bus.id}`,
        busId: bus.id,
        busCode: bus.code,
        category: 'anomaly',
        severity: 'warning',
        title: `Route deviation on ${bus.code}`,
        detail: note,
        timestamp: now,
        acknowledged: false,
      });
    }

    set({
      nowMs: now,
      safetyRecords: updatedSafety,
      alerts: nextAlerts,
    });
  },

  triggerDriverSos: (busId, kind, note) => {
    const now = Date.now();
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    if (!bus) return;

    const kindLabel =
      kind === 'emergency_sos'
        ? 'EMERGENCY SOS'
        : kind === 'medical'
          ? 'MEDICAL ASSISTANCE SOS'
          : 'MECHANICAL BREAKDOWN';
    const detail =
      note?.trim() ||
      `${bus.driverName} triggered ${kindLabel} near ${bus.coordinates.lat.toFixed(4)}, ${bus.coordinates.lng.toFixed(4)} (${bus.routeName}).`;

    const sosAlert: Alert = {
      id: `alert-sos-${now}-${bus.id}`,
      schoolId: bus.schoolId,
      dedupeKey: `breakdown:${bus.id}`,
      busId: bus.id,
      busCode: bus.code,
      category: 'breakdown',
      severity: 'error',
      title: `${kindLabel} · ${bus.code}`,
      detail,
      timestamp: now,
      acknowledged: false,
    };

    const nextLog: LocationAccessLog = {
      id: `log-sos-${now}`,
      actorRole: 'driver',
      actorName: bus.driverName,
      busCode: bus.code,
      action: `Submitted ${kindLabel} dispatch alert`,
      timestamp: now,
      status: 'granted',
    };

    set({
      nowMs: now,
      alerts: upsertAlert(state.alerts, sosAlert),
      accessLogs: [nextLog, ...state.accessLogs].slice(0, 50),
    });
  },

  approveBreakdownReassignment: ({
    blockedBusId,
    targetBusId,
    stopIds,
    studentIds,
    estimatedDetourKm,
  }) => {
    const state = get();
    const blockedBus = state.buses.find((b) => b.id === blockedBusId);
    const targetBus = state.buses.find((b) => b.id === targetBusId);
    if (!blockedBus || !targetBus || blockedBusId === targetBusId) {
      return { ok: false, error: 'Select a valid backup bus.' };
    }

    const currentTargetSeats = getAssignedCountForBus(
      state.students,
      targetBusId,
    );
    if (currentTargetSeats + studentIds.length > targetBus.capacity) {
      return {
        ok: false,
        error: `Capacity check failed: ${targetBus.code} has ${
          targetBus.capacity - currentTargetSeats
        } free seats, needs ${studentIds.length}.`,
      };
    }

    const now = Date.now();
    const moveStopSet = new Set(stopIds);
    const moveStudentSet = new Set(studentIds);
    const maxTargetSeq = state.stops
      .filter((s) => s.busId === targetBusId)
      .reduce((max, s) => Math.max(max, s.sequence), 0);

    let seqCursor = maxTargetSeq;
    const updatedStops = state.stops.map((s) => {
      if (!moveStopSet.has(s.id)) return s;
      seqCursor += 1;
      return {
        ...s,
        busId: targetBusId,
        sequence: seqCursor,
        optimisedSequence: seqCursor,
        delayMinutes: s.delayMinutes + 4,
      };
    });

    const workingStudents = [...state.students];
    const updatedStudents = workingStudents.map((stu) => {
      if (!moveStudentSet.has(stu.id)) return stu;
      const freeSeat = findNextAvailableSeat(
        workingStudents,
        targetBusId,
        targetBus.capacity,
        stu.id,
      );
      const reassigned: Student = {
        ...stu,
        busId: targetBusId,
        seatNumber: freeSeat ?? undefined,
      };
      // Update inline copy so next reassigned student receives distinct free seat
      const idx = workingStudents.findIndex((w) => w.id === stu.id);
      if (idx >= 0) workingStudents[idx] = reassigned;
      return reassigned;
    });

    const movedStopCoords: LngLatTuple[] = updatedStops
      .filter((s) => moveStopSet.has(s.id))
      .map((s) => [s.coordinates.lng, s.coordinates.lat]);

    const updatedBuses = state.buses.map((b) => {
      if (b.id === blockedBusId) {
        return {
          ...b,
          status: 'offline' as const,
          driverStatus: 'offline' as const,
          speedKmh: 0,
        };
      }
      if (b.id === targetBusId) {
        return {
          ...b,
          optimisedPath: [...b.optimisedPath, ...movedStopCoords],
          optimisedMetrics: {
            ...b.optimisedMetrics,
            distanceKm: Number(
              (b.optimisedMetrics.distanceKm + estimatedDetourKm).toFixed(1),
            ),
            durationMin:
              b.optimisedMetrics.durationMin +
              Math.max(4, Math.round(estimatedDetourKm * 2.5)),
          },
          predictedEtaMinutes: b.predictedEtaMinutes + 4,
          etaToDestinationMinutes: b.etaToDestinationMinutes + 4,
        };
      }
      return b;
    });

    const alertItem: Alert = {
      id: `alert-brk-${now}-${blockedBusId}`,
      schoolId: blockedBus.schoolId,
      dedupeKey: `breakdown:${blockedBusId}`,
      busId: targetBusId,
      busCode: targetBus.code,
      category: 'breakdown',
      severity: 'warning',
      title: `Breakdown Transfer: ${blockedBus.code} → ${targetBus.code}`,
      detail: `Reassigned ${studentIds.length} students & ${stopIds.length} stops (+${estimatedDetourKm.toFixed(1)} km detour · Simulated Demo Data).`,
      timestamp: now,
      acknowledged: false,
    };

    const logEntry: LocationAccessLog = {
      id: `log-brk-${now}`,
      actorRole: 'admin',
      actorName: state.session?.name ?? 'Transport Ops Admin',
      busCode: targetBus.code,
      action: `Approved breakdown transfer from ${blockedBus.code} (${studentIds.length} students, +${estimatedDetourKm.toFixed(1)} km)`,
      timestamp: now,
      status: 'granted',
    };

    set({
      nowMs: now,
      buses: updatedBuses,
      stops: updatedStops,
      students: updatedStudents,
      alerts: upsertAlert(state.alerts, alertItem),
      accessLogs: [logEntry, ...state.accessLogs].slice(0, 60),
    });
    return { ok: true };
  },

  setParentSkipPickup: (studentId, skip, date, reason) => {
    const now = Date.now();
    const state = get();
    const student = state.students.find((s) => s.id === studentId);
    const bus = state.buses.find((b) => b.id === student?.busId);
    if (!student || !bus) {
      return { ok: false, error: 'Student or bus not found.' };
    }

    const leaveDate = date?.trim() || new Date().toISOString().slice(0, 10);
    const nextLeave = skip
      ? {
          isAbsentToday: true,
          date: leaveDate,
          reason: reason?.trim() || 'Parent requested skip pickup today',
          markedBy: 'parent' as const,
          updatedAt: now,
        }
      : {
          isAbsentToday: false,
          date: leaveDate,
          reason: undefined,
          markedBy: 'parent' as const,
          updatedAt: now,
        };

    const nextBoardingStatus: BoardingStatus = skip
      ? 'absent'
      : student.boardingStatus === 'absent'
        ? 'waiting'
        : student.boardingStatus;

    const leaveAlert: Alert = {
      id: `alert-leave-${now}-${studentId}`,
      schoolId: bus.schoolId,
      dedupeKey: `leave:${studentId}`,
      busId: bus.id,
      busCode: bus.code,
      category: 'leave',
      severity: 'info',
      title: skip
        ? `Skip Pickup Today: ${student.name}`
        : `Pickup Restored: ${student.name}`,
      detail: skip
        ? `${student.parentName} marked ${student.name} Absent Today (${leaveDate})${nextLeave.reason ? ` · ${nextLeave.reason}` : ''}.`
        : `${student.parentName} cancelled Skip Pickup for ${student.name}.`,
      timestamp: now,
      acknowledged: false,
    };

    const logEntry: LocationAccessLog = {
      id: `log-leave-${now}-${studentId}`,
      actorRole: 'parent',
      actorName: student.parentName,
      busCode: bus.code,
      studentName: student.name,
      action: skip
        ? `Marked Absent Today / Skip Pickup (${leaveDate})`
        : 'Cancelled Skip Pickup leave request',
      timestamp: now,
      status: 'granted',
    };

    set({
      nowMs: now,
      students: state.students.map((s) =>
        s.id === studentId
          ? {
              ...s,
              boardingStatus: nextBoardingStatus,
              leaveRequest: nextLeave,
            }
          : s,
      ),
      alerts: upsertAlert(state.alerts, leaveAlert),
      accessLogs: [logEntry, ...state.accessLogs].slice(0, 60),
    });
    return { ok: true };
  },

  submitDeletionRequest: (studentId, reason) => {
    const state = get();
    const student = state.students.find((s) => s.id === studentId);
    const bus = state.buses.find((b) => b.id === student?.busId);
    if (!student || !bus) {
      return { ok: false, error: 'Student or bus record not found.' };
    }

    const alreadyPending = state.deletionRequests.some(
      (r) => r.studentId === studentId && r.status === 'pending',
    );
    if (alreadyPending) {
      return {
        ok: false,
        error: 'A deletion request for this child is already pending review.',
      };
    }

    const now = Date.now();
    const req: DeletionRequest = {
      id: `del-${now}-${studentId}`,
      schoolId: bus.schoolId,
      studentId,
      studentName: student.name,
      parentName: student.parentName,
      busId: bus.id,
      busCode: bus.code,
      reason:
        reason.trim() ||
        'Parent requested erasure of child location & boarding history.',
      requestedAt: now,
      status: 'pending',
    };

    const log: LocationAccessLog = {
      id: `log-delreq-${now}-${studentId}`,
      actorRole: 'parent',
      actorName: student.parentName,
      busCode: bus.code,
      studentName: student.name,
      action: 'Submitted Location Data Deletion request',
      timestamp: now,
      status: 'granted',
    };

    set({
      nowMs: now,
      deletionRequests: [req, ...state.deletionRequests],
      accessLogs: [log, ...state.accessLogs].slice(0, 60),
    });
    return { ok: true };
  },

  approveAndPurgeDeletionRequest: (requestId) => {
    const now = Date.now();
    const state = get();
    const req = state.deletionRequests.find((r) => r.id === requestId);
    if (!req || req.status === 'purged') return;

    const scrubbedLogs = state.accessLogs.map((log) =>
      log.studentName === req.studentName
        ? {
            ...log,
            studentName: '[Purged by DPDP Request]',
            status: 'purged' as const,
          }
        : log,
    );

    const purgeAudit: LocationAccessLog = {
      id: `log-purge-${now}-${req.id}`,
      actorRole: 'admin',
      actorName: state.session?.name ?? 'Transport Ops Admin',
      busCode: req.busCode,
      studentName: '[Purged]',
      action: `Approved & purged historical location data (${req.id})`,
      timestamp: now,
      status: 'purged',
    };

    set({
      nowMs: now,
      deletionRequests: state.deletionRequests.map((r) =>
        r.id === requestId ? { ...r, status: 'purged', purgedAt: now } : r,
      ),
      accessLogs: [purgeAudit, ...scrubbedLogs].slice(0, 60),
    });
  },

  processRazorpayPayment: ({
    paymentId,
    studentId,
    cycle,
    method,
    simulateFailure = false,
    externalTransactionId,
    amountOverrideInr,
  }) => {
    const now = Date.now();
    const state = get();
    const student = state.students.find((s) => s.id === studentId);
    const bus = state.buses.find((b) => b.id === student?.busId);
    if (!student || !bus) {
      return { ok: false, error: 'Student or bus not found.' };
    }

    const plan = FEE_PLANS[cycle];
    const txId =
      externalTransactionId?.trim() ||
      (simulateFailure
        ? `pay_RzpFail${String(now).slice(-6)}`
        : `pay_RzpTest${String(now).slice(-6)}`);
    const existing = paymentId
      ? state.payments.find((p) => p.id === paymentId)
      : undefined;
    const resolvedAmount =
      typeof amountOverrideInr === 'number' && amountOverrideInr > 0
        ? amountOverrideInr
        : plan.totalInr;

    if (simulateFailure) {
      const failedRecord: PaymentRecord = existing
        ? {
            ...existing,
            status: 'failed',
            transactionId: txId,
            method,
          }
        : {
            id: `inv-${now}`,
            schoolId: bus.schoolId,
            receiptId: `RCP-VNPS-2026-${String(now).slice(-4)}`,
            studentId: student.id,
            studentName: student.name,
            parentName: student.parentName,
            busId: bus.id,
            busCode: bus.code,
            monthKey: '2026-12',
            billingPeriod:
              cycle === 'yearly' ? 'AY 2026–27 (Annual)' : 'Dec 2026',
            cycle,
            amountInr: plan.totalInr,
            status: 'failed',
            transactionId: txId,
            method,
            paidAt: null,
            dueDate: '20 Dec 2026',
          };

      set({
        nowMs: now,
        payments: existing
          ? state.payments.map((p) => (p.id === existing.id ? failedRecord : p))
          : [failedRecord, ...state.payments],
      });
      return {
        ok: false,
        record: failedRecord,
        error: 'Simulated Razorpay Test payment failure. Please retry.',
      };
    }

    const paidRecord: PaymentRecord = existing
      ? {
          ...existing,
          cycle,
          billingPeriod:
            cycle === 'yearly' ? 'AY 2026–27 (Annual)' : existing.billingPeriod,
          amountInr: resolvedAmount,
          status: 'paid',
          transactionId: txId,
          method,
          paidAt: now,
        }
      : {
          id: `inv-${now}`,
          schoolId: bus.schoolId,
          receiptId: `RCP-VNPS-2026-${String(now).slice(-4)}`,
          studentId: student.id,
          studentName: student.name,
          parentName: student.parentName,
          busId: bus.id,
          busCode: bus.code,
          monthKey: '2026-12',
          billingPeriod:
            cycle === 'yearly' ? 'AY 2026–27 (Annual)' : 'Dec 2026',
          cycle,
          amountInr: resolvedAmount,
          status: 'paid',
          transactionId: txId,
          method,
          paidAt: now,
          dueDate: '20 Dec 2026',
        };

    const nextPayments = existing
      ? state.payments.map((p) => (p.id === existing.id ? paidRecord : p))
      : [paidRecord, ...state.payments];

    const feePaidAlert: Alert = {
      id: `alert-paid-${now}-${student.id}`,
      schoolId: bus.schoolId,
      dedupeKey: `fee:${student.id}`,
      busId: bus.id,
      busCode: bus.code,
      category: 'fee',
      severity: 'info',
      title: `Transport Fee Paid (${paidRecord.billingPeriod})`,
      detail: `Received ₹${paidRecord.amountInr.toLocaleString('en-IN')} via ${method} · Receipt ${paidRecord.receiptId}.`,
      timestamp: now,
      acknowledged: true,
    };

    set({
      nowMs: now,
      payments: nextPayments,
      alerts: upsertAlert(state.alerts, feePaidAlert),
    });

    return { ok: true, record: paidRecord };
  },

  acknowledgeAlert: (alertId) =>
    set((state) => ({
      alerts: state.alerts.map((a) =>
        a.id === alertId ? { ...a, acknowledged: true } : a,
      ),
    })),

  acknowledgeAllAlerts: () =>
    set((state) => ({
      alerts: state.alerts.map((a) => ({ ...a, acknowledged: true })),
    })),

  tickClock: () => {
    const now = Date.now();
    const state = get();
    const newlyStaleBuses = state.buses.filter(
      (b) =>
        state.trips[b.id]?.status === 'in_progress' &&
        b.driverStatus !== 'offline' &&
        b.driverStatus !== 'stale' &&
        now - b.lastSeenAt > STALE_THRESHOLD_MS,
    );

    if (newlyStaleBuses.length === 0) {
      set({ nowMs: now });
      return;
    }

    const staleIds = new Set(newlyStaleBuses.map((b) => b.id));
    const staleDriverIds = new Set(newlyStaleBuses.map((b) => b.driverId));
    let nextAlerts = state.alerts;
    newlyStaleBuses.forEach((b) => {
      nextAlerts = upsertAlert(nextAlerts, {
        id: `alert-autostale-${now}-${b.id}`,
        schoolId: b.schoolId,
        dedupeKey: `stale:${b.id}`,
        busId: b.id,
        busCode: b.code,
        category: 'stale',
        severity: 'error',
        title: `Stale GPS telemetry on ${b.code}`,
        detail: `${b.routeName} has not reported a GPS ping for > 30s. Fallback ETA active.`,
        timestamp: now,
        acknowledged: false,
      });
    });

    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        staleIds.has(b.id)
          ? { ...b, status: 'offline', driverStatus: 'stale', speedKmh: 0 }
          : b,
      ),
      drivers: state.drivers.map((d) =>
        staleDriverIds.has(d.id) ? { ...d, driverStatus: 'stale' } : d,
      ),
      alerts: nextAlerts,
    });
  },

  applyRemoteBusLocation: (loc) => {
    if (
      !Number.isFinite(loc.lat) ||
      !Number.isFinite(loc.lng) ||
      loc.lat < -90 ||
      loc.lat > 90 ||
      loc.lng < -180 ||
      loc.lng > 180
    ) {
      return;
    }
    const state = get();
    const targetBus = state.buses.find((b) => b.id === loc.busId);
    if (!targetBus) return;
    if (
      loc.timestamp < targetBus.lastPingAt ||
      (loc.timestamp === targetBus.lastPingAt &&
        loc.lat === targetBus.coordinates.lat &&
        loc.lng === targetBus.coordinates.lng &&
        loc.driverStatus === targetBus.driverStatus)
    ) {
      return;
    }

    const now = Date.now();
    const coordsChanged =
      Math.abs(loc.lat - targetBus.coordinates.lat) > 0.00001 ||
      Math.abs(loc.lng - targetBus.coordinates.lng) > 0.00001;

    set({
      nowMs: now,
      buses: state.buses.map((b) =>
        b.id === loc.busId
          ? {
              ...b,
              coordinates: { lat: loc.lat, lng: loc.lng },
              speedKmh: loc.speedKmh,
              headingDeg: loc.headingDeg,
              driverStatus: loc.driverStatus,
              status:
                loc.driverStatus === 'offline'
                  ? 'offline'
                  : b.delayMinutes > DELAY_THRESHOLD_MIN
                    ? 'delayed'
                    : 'en_route',
              lastSeenAt: loc.timestamp,
              lastPingAt: loc.timestamp,
            }
          : b,
      ),
    });

    if (loc.driverStatus !== 'offline' && coordsChanged) {
      const activeTrip = state.trips[loc.busId];
      get().evaluateBusGeofences(
        loc.busId,
        { lat: loc.lat, lng: loc.lng },
        {
          allowSchoolGate:
            !activeTrip ||
            activeTrip.status !== 'in_progress' ||
            activeTrip.currentPathIndex > 1 ||
            activeTrip.pingCount > 2,
          syncToFirestore:
            state.session?.role === 'driver' || state.session?.role === 'admin',
        },
      );
    }
  },

  mergeRemoteBuses: (remoteBuses) => {
    if (remoteBuses.length === 0) return;
    const state = get();
    const existingIds = new Set(state.buses.map((b) => b.id));
    const remoteById = new Map(remoteBuses.map((b) => [b.id, b]));
    const now = Date.now();

    const updated = state.buses.map((b) => {
      const remote = remoteById.get(b.id);
      if (!remote) return b;
      return {
        ...b,
        ...remote,
        naivePath:
          remote.naivePath && remote.naivePath.length > 1
            ? remote.naivePath
            : b.naivePath,
        optimisedPath:
          remote.optimisedPath && remote.optimisedPath.length > 1
            ? remote.optimisedPath
            : b.optimisedPath,
        naiveMetrics: remote.naiveMetrics ?? b.naiveMetrics,
        optimisedMetrics: remote.optimisedMetrics ?? b.optimisedMetrics,
      };
    });

    const additions: Bus[] = remoteBuses
      .filter((b) => !existingIds.has(b.id))
      .map((raw) => {
        const record = raw as Bus & {
          busNumber?: string;
          routeId?: string;
        };
        const coords: Coordinates = record.coordinates ?? {
          lat: 11.1404,
          lng: 78.5919,
        };
        const defaultPath: LngLatTuple[] = [
          [coords.lng - 0.004, coords.lat - 0.003],
          [coords.lng, coords.lat],
          [coords.lng + 0.005, coords.lat + 0.004],
        ];
        const rawStatusStr = String(record.status ?? 'online');
        const driverStatus: DriverPresenceStatus =
          record.driverStatus ??
          (rawStatusStr === 'offline'
            ? 'offline'
            : rawStatusStr === 'active' || rawStatusStr === 'en_route'
              ? 'active'
              : 'online');
        const busStatus: BusOperationalStatus =
          rawStatusStr === 'offline'
            ? 'offline'
            : rawStatusStr === 'active' || rawStatusStr === 'en_route'
              ? 'en_route'
              : rawStatusStr === 'delayed'
                ? 'delayed'
                : 'idle';

        return {
          id: record.id,
          schoolId: record.schoolId ?? state.selectedSchoolId ?? 'school-01',
          code: record.code ?? record.busNumber ?? record.id,
          plateNumber: record.plateNumber ?? record.busNumber ?? record.id,
          routeName:
            record.routeName ?? record.routeId ?? 'Live Firebase Route',
          driverId: record.driverId ?? `drv-${record.id}`,
          driverName: record.driverName ?? 'Assigned Driver',
          driverPhone: record.driverPhone ?? '+91 98450 00000',
          attendantName: record.attendantName ?? 'Route Attendant',
          capacity: Number(record.capacity) || 32,
          coordinates: coords,
          headingDeg: Number(record.headingDeg) || 0,
          speedKmh: Number(record.speedKmh) || 0,
          status: busStatus,
          driverStatus,
          lastSeenAt: record.lastSeenAt ?? now,
          lastPingAt: record.lastPingAt ?? now,
          delayMinutes: Number(record.delayMinutes) || 0,
          baselineEtaMinutes: Number(record.baselineEtaMinutes) || 14,
          predictedEtaMinutes: Number(record.predictedEtaMinutes) || 11,
          etaToDestinationMinutes:
            Number(record.etaToDestinationMinutes) || 11,
          nextStopId: record.nextStopId ?? null,
          activeRouteMode: record.activeRouteMode ?? 'optimised',
          approvalStatus: record.approvalStatus ?? 'approved',
          naiveMetrics: record.naiveMetrics ?? {
            distanceKm: 12.4,
            durationMin: 34,
            fuelLiters: 2.9,
            co2Kg: 7.4,
            stopOrderSummary: ['Origin', 'Stop 1', 'Destination'],
          },
          optimisedMetrics: record.optimisedMetrics ?? {
            distanceKm: 10.6,
            durationMin: 28,
            fuelLiters: 2.4,
            co2Kg: 6.1,
            stopOrderSummary: ['Origin', 'Stop 1', 'Destination'],
          },
          naivePath:
            record.naivePath && record.naivePath.length > 1
              ? record.naivePath
              : defaultPath,
          optimisedPath:
            record.optimisedPath && record.optimisedPath.length > 1
              ? record.optimisedPath
              : defaultPath,
        };
      });

    set({ buses: [...updated, ...additions] });
  },

  mergeRemoteRoutes: (remoteRoutes) => {
    if (remoteRoutes.length === 0) return;
    const state = get();
    const routeByBus = new Map(remoteRoutes.map((r) => [r.busId, r]));
    const stopPatchById = new Map<string, Partial<Stop>>();
    const remoteStopsList: Stop[] = [];

    remoteRoutes.forEach((r) => {
      r.stops?.forEach((s, index) => {
        const rawStop = s as Partial<Stop> & {
          lat?: number;
          lng?: number;
          time?: string;
        };
        const coords =
          rawStop.coordinates ??
          (typeof rawStop.lat === 'number' && typeof rawStop.lng === 'number'
            ? { lat: rawStop.lat, lng: rawStop.lng }
            : { lat: 11.1404, lng: 78.5919 });
        const normalized: Stop = {
          id: rawStop.id ?? `${r.busId}-stop-${index + 1}`,
          schoolId: rawStop.schoolId ?? state.selectedSchoolId ?? 'school-01',
          busId: rawStop.busId ?? r.busId,
          name: rawStop.name ?? `Stop ${index + 1}`,
          landmark: rawStop.landmark ?? r.routeName ?? 'Route Stop',
          stopKind: rawStop.stopKind ?? 'pickup',
          sequence: rawStop.sequence ?? index + 1,
          optimisedSequence: rawStop.optimisedSequence ?? index + 1,
          coordinates: coords,
          scheduledTime: rawStop.scheduledTime ?? rawStop.time ?? '07:45 AM',
          estimatedTime: rawStop.estimatedTime ?? rawStop.time ?? '07:45 AM',
          baselineEtaMinutes: rawStop.baselineEtaMinutes ?? (index + 1) * 5,
          predictedEtaMinutes: rawStop.predictedEtaMinutes ?? (index + 1) * 4,
          etaMinutes: rawStop.etaMinutes ?? (index + 1) * 4,
          delayMinutes: rawStop.delayMinutes ?? 0,
          status: rawStop.status ?? (index === 0 ? 'next' : 'upcoming'),
          studentIds: rawStop.studentIds ?? [],
          distanceFromPrevKm: rawStop.distanceFromPrevKm ?? 1.4,
        };
        stopPatchById.set(normalized.id, normalized);
        remoteStopsList.push(normalized);
      });
    });

    const existingStopIds = new Set(state.stops.map((s) => s.id));
    const newStops = remoteStopsList.filter((s) => !existingStopIds.has(s.id));

    set({
      buses: state.buses.map((b) => {
        const r = routeByBus.get(b.id);
        return r?.routeName ? { ...b, routeName: r.routeName } : b;
      }),
      stops: [
        ...state.stops.map((s) => {
          const patch = stopPatchById.get(s.id);
          return patch ? { ...s, ...patch } : s;
        }),
        ...newStops,
      ],
    });
  },

  recordStudentAttendanceLog: (log) =>
    set((state) => {
      const deduped = state.attendanceLogs.filter((item) => item.id !== log.id);
      const nextLogs = [log, ...deduped]
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 120);

      const nextStudents = state.students.map((stu) => {
        if (stu.id !== log.studentId) return stu;
        if ((stu.lastAttendanceAt ?? 0) > log.timestamp) return stu;
        return {
          ...stu,
          boardingStatus: log.status,
          lastAttendanceAt: log.timestamp,
          lastAttendanceStop: log.stopName,
        };
      });

      return {
        attendanceLogs: nextLogs,
        students: nextStudents,
      };
    }),

  mergeRemoteAttendance: (records) => {
    if (records.length === 0) return;
    const state = get();
    const sortedRemote = [...records].sort((a, b) => b.timestamp - a.timestamp);

    // Preserve local entries unless Firestore already echoed a matching scan or id
    const preservedLocal = state.attendanceLogs.filter((localItem) => {
      if (localItem.source === 'seed') return true;
      const matchesRemoteId = sortedRemote.some((r) => r.id === localItem.id);
      if (matchesRemoteId) return false;
      const echoed = sortedRemote.some(
        (r) =>
          r.studentId === localItem.studentId &&
          r.status === localItem.status &&
          Math.abs(r.timestamp - localItem.timestamp) < 15_000,
      );
      return !echoed;
    });

    const combinedById = new Map<string, AttendanceLogRecord>();
    sortedRemote.forEach((rec) => {
      combinedById.set(rec.id, rec);
    });
    preservedLocal.forEach((rec) => {
      if (!combinedById.has(rec.id)) {
        combinedById.set(rec.id, rec);
      }
    });

    const nextLogs = Array.from(combinedById.values())
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 120);

    const latestByStudent = new Map<string, AttendanceLogRecord>();
    sortedRemote.forEach((rec) => {
      const existing = latestByStudent.get(rec.studentId);
      if (!existing || rec.timestamp > existing.timestamp) {
        latestByStudent.set(rec.studentId, rec);
      }
    });

    let studentChanged = false;
    const nextStudents = state.students.map((stu) => {
      const latest = latestByStudent.get(stu.id);
      if (!latest) return stu;
      const localTs = stu.lastAttendanceAt ?? 0;
      if (latest.timestamp < localTs) return stu;
      if (
        latest.status === stu.boardingStatus &&
        latest.timestamp === stu.lastAttendanceAt &&
        latest.stopName === stu.lastAttendanceStop
      ) {
        return stu;
      }
      studentChanged = true;
      return {
        ...stu,
        boardingStatus: latest.status,
        lastAttendanceAt: latest.timestamp,
        lastAttendanceStop: latest.stopName,
      };
    });

    set({
      attendanceLogs: nextLogs,
      students: studentChanged ? nextStudents : state.students,
    });
  },

  evaluateBusGeofences: (busId, coords, options) => {
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    if (!bus) return;

    const trip = state.trips[busId];
    const todayDate = new Date().toISOString().slice(0, 10);
    const tripKey = trip?.startedAt
      ? `${trip.id}-${trip.startedAt}`
      : `${trip?.id ?? busId}-${todayDate}`;

    const busStops = state.stops.filter((s) => s.busId === busId);
    const school = state.schools.find((s) => s.id === bus.schoolId);
    const targets = buildRouteGeofenceTargets(
      busStops,
      school?.coordinates,
      `${school?.shortName ?? 'School'} Gate`,
    );

    if (targets.length === 0) return;

    const keyPrefix = `${busId}::${tripKey}::`;
    const alreadyAlerted = new Set<string>();
    Object.keys(state.alertedGeofenceKeys).forEach((compositeKey) => {
      if (compositeKey.startsWith(keyPrefix)) {
        alreadyAlerted.add(compositeKey.slice(keyPrefix.length));
      }
    });
    state.geofenceNotifications.forEach((n) => {
      if (n.busId === busId && (n.tripId === tripKey || !n.tripId)) {
        if (n.stopId) alreadyAlerted.add(n.stopId);
      }
    });

    const matches = detectGeofenceEntries(coords, targets, alreadyAlerted, {
      allowSchoolGate: options?.allowSchoolGate ?? true,
    });

    if (matches.length === 0) return;

    const now = Date.now();
    const nextAlertedKeys = { ...state.alertedGeofenceKeys };
    const newRecords: GeofenceNotificationRecord[] = [];
    let nextAlerts = state.alerts;

    matches.forEach((match) => {
      nextAlertedKeys[`${keyPrefix}${match.targetId}`] = true;
      const msgText =
        match.type === 'arrived'
          ? `${bus.code} arrived at ${match.stopName} (~${match.distanceMeters}m)`
          : `${bus.code} approaching ${match.stopName} (~${match.distanceMeters}m away)`;
      const docId = buildGeofenceNotificationDocId(
        busId,
        tripKey,
        match.targetId,
      );

      newRecords.push({
        id: docId,
        busId,
        busCode: bus.code,
        stopId: match.targetId,
        stopName: match.stopName,
        type: match.type,
        message: msgText,
        distanceMeters: match.distanceMeters,
        tripId: tripKey,
        timestamp: now,
      });

      nextAlerts = upsertAlert(nextAlerts, {
        id: `alert-gf-${now}-${match.targetId}`,
        schoolId: bus.schoolId,
        dedupeKey: `geofence:${busId}:${tripKey}:${match.targetId}`,
        busId,
        busCode: bus.code,
        category: 'arrival',
        severity: 'info',
        title: msgText,
        detail: `Geofence 200m triggered (${match.type.toUpperCase()}) at ${match.stopName}.`,
        timestamp: now,
        acknowledged: false,
      });

      if (options?.syncToFirestore && isFirebaseConfigured) {
        void createGeofenceNotificationInFirestore({
          busId,
          busCode: bus.code,
          stopId: match.targetId,
          stopName: match.stopName,
          type: match.type,
          message: msgText,
          distanceMeters: match.distanceMeters,
          tripId: tripKey,
        }).catch(() => {});
      }
    });

    const existingIds = new Set(newRecords.map((r) => r.id));
    const nextGeofenceNotifications = [
      ...newRecords,
      ...state.geofenceNotifications.filter((n) => !existingIds.has(n.id)),
    ]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 60);

    set({
      alertedGeofenceKeys: nextAlertedKeys,
      geofenceNotifications: nextGeofenceNotifications,
      alerts: nextAlerts,
    });
  },

  mergeRemoteGeofenceNotifications: (records) => {
    if (records.length === 0) return;
    const state = get();
    const byId = new Map<string, GeofenceNotificationRecord>();
    state.geofenceNotifications.forEach((n) => byId.set(n.id, n));
    records.forEach((r) => byId.set(r.id, r));

    const nextAlertedKeys = { ...state.alertedGeofenceKeys };
    records.forEach((r) => {
      if (r.tripId && r.stopId) {
        nextAlertedKeys[`${r.busId}::${r.tripId}::${r.stopId}`] = true;
      }
    });

    const sorted = Array.from(byId.values())
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 60);

    set({
      geofenceNotifications: sorted,
      alertedGeofenceKeys: nextAlertedKeys,
    });
  },

  mergeRemotePayments: (records) => {
    if (records.length === 0) return;
    const state = get();
    const nextPayments = [...state.payments];
    let nextAlerts = state.alerts;

    records.forEach((remote) => {
      const idxByIdOrTx = nextPayments.findIndex(
        (p) =>
          p.id === remote.id ||
          (Boolean(remote.transactionId) &&
            remote.transactionId !== 'Pending Checkout' &&
            p.transactionId === remote.transactionId),
      );
      const idxByStudentPending =
        idxByIdOrTx >= 0
          ? idxByIdOrTx
          : nextPayments.findIndex(
              (p) =>
                p.studentId === remote.studentId &&
                remote.status === 'paid' &&
                p.status !== 'paid' &&
                (p.billingPeriod === remote.billingPeriod ||
                  p.monthKey === remote.monthKey),
            );
      const idxFallbackStudentDue =
        idxByStudentPending >= 0
          ? idxByStudentPending
          : nextPayments.findIndex(
              (p) =>
                p.studentId === remote.studentId &&
                remote.status === 'paid' &&
                p.status !== 'paid',
            );

      const matchIdx =
        idxByIdOrTx >= 0
          ? idxByIdOrTx
          : idxByStudentPending >= 0
            ? idxByStudentPending
            : idxFallbackStudentDue;

      if (matchIdx >= 0) {
        const current = nextPayments[matchIdx];
        if (current.status === 'paid' && remote.status !== 'paid') {
          return;
        }
        nextPayments[matchIdx] = {
          ...current,
          ...remote,
          id: current.id,
          schoolId: current.schoolId || remote.schoolId,
          busCode: current.busCode || remote.busCode,
          parentName: current.parentName || remote.parentName,
        };
      } else {
        nextPayments.unshift(remote);
      }

      if (remote.status === 'paid' && remote.studentId) {
        const ts = remote.paidAt ?? Date.now();
        nextAlerts = upsertAlert(nextAlerts, {
          id: `alert-paid-${ts}-${remote.studentId}`,
          schoolId: remote.schoolId || 'school-01',
          dedupeKey: `fee:${remote.studentId}`,
          busId: remote.busId,
          busCode: remote.busCode,
          category: 'fee',
          severity: 'info',
          title: `Transport Fee Paid (${remote.billingPeriod})`,
          detail: `Received ₹${remote.amountInr.toLocaleString('en-IN')} · Receipt ${remote.receiptId}.`,
          timestamp: ts,
          acknowledged: true,
        });
      }
    });

    set({
      payments: nextPayments,
      alerts: nextAlerts,
    });
  },
}));

export function useT() {
  const language = useTransportStore((s) => s.language);
  return useCallback(
    (key: TranslationKey) => translate(language, key),
    [language],
  );
}
