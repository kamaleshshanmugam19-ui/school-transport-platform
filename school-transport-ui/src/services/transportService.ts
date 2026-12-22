import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { onValue, ref, set } from 'firebase/database';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import type { QueryConstraint, Unsubscribe } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured, rtdb } from '../lib/firebase';
import type {
  AttendanceLogRecord,
  BoardingStatus,
  Bus,
  Coordinates,
  DriverPresenceStatus,
  GeofenceNotificationRecord,
  GeofenceNotificationType,
  Stop,
  UserRole,
} from '../types/transport';

export interface FirebaseUserProfile {
  uid: string;
  role: UserRole;
  name: string;
  email: string;
  assignedBusId?: string;
  studentId?: string;
}

export interface RouteRecordDoc {
  id: string;
  busId: string;
  schoolId: string;
  routeName: string;
  stops: Stop[];
  updatedAt?: number;
}

export interface StudentAttendanceDoc {
  id: string;
  studentId: string;
  studentName: string;
  busId: string;
  stopName?: string;
  date: string;
  status: BoardingStatus;
  markedBy?: string;
  markedByName?: string;
  updatedBy: string;
  timestamp?: number;
  updatedAt: number;
  source?: 'qr_scan' | 'manual' | 'seed';
}

export interface RecordQrAttendanceInput {
  studentId: string;
  studentName: string;
  busId: string;
  stopName: string;
  status: 'boarded' | 'dropped_off';
  markedBy: string;
  markedByName?: string;
  source?: 'qr_scan' | 'manual';
}

function resolveFirestoreTimestampMs(
  rawTs: unknown,
  fallbackUpdatedAt?: unknown,
): number {
  if (rawTs instanceof Timestamp) {
    return rawTs.toMillis();
  }
  if (
    rawTs &&
    typeof rawTs === 'object' &&
    'toMillis' in rawTs &&
    typeof (rawTs as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (rawTs as { toMillis: () => number }).toMillis();
  }
  if (
    rawTs &&
    typeof rawTs === 'object' &&
    'seconds' in rawTs &&
    typeof (rawTs as { seconds?: unknown }).seconds === 'number'
  ) {
    return (rawTs as { seconds: number }).seconds * 1000;
  }
  if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
    return rawTs;
  }
  if (typeof fallbackUpdatedAt === 'number' && Number.isFinite(fallbackUpdatedAt)) {
    return fallbackUpdatedAt;
  }
  return Date.now();
}

function normalizeBoardingStatus(raw: unknown): BoardingStatus {
  if (
    raw === 'boarded' ||
    raw === 'dropped_off' ||
    raw === 'absent' ||
    raw === 'waiting'
  ) {
    return raw;
  }
  return 'waiting';
}

function mapAttendanceDocToRecord(
  id: string,
  data: Record<string, unknown>,
): AttendanceLogRecord {
  const timestamp = resolveFirestoreTimestampMs(data.timestamp, data.updatedAt);
  const source: AttendanceLogRecord['source'] =
    data.source === 'qr_scan' ||
    data.source === 'manual' ||
    data.source === 'seed'
      ? data.source
      : 'qr_scan';

  return {
    id,
    studentId: typeof data.studentId === 'string' ? data.studentId : id,
    studentName:
      typeof data.studentName === 'string' && data.studentName
        ? data.studentName
        : 'Student',
    busId: typeof data.busId === 'string' ? data.busId : '',
    stopName:
      typeof data.stopName === 'string' && data.stopName
        ? data.stopName
        : typeof data.stopId === 'string' && data.stopId
          ? data.stopId
          : 'Route Stop',
    status: normalizeBoardingStatus(data.status),
    markedBy:
      typeof data.markedBy === 'string' && data.markedBy
        ? data.markedBy
        : typeof data.updatedBy === 'string'
          ? data.updatedBy
          : 'Driver',
    markedByName:
      typeof data.markedByName === 'string' && data.markedByName
        ? data.markedByName
        : typeof data.updatedBy === 'string'
          ? data.updatedBy
          : undefined,
    timestamp,
    date: typeof data.date === 'string' ? data.date : undefined,
    source,
  };
}

export interface LiveBusLocationPayload {
  busId: string;
  busCode?: string;
  lat: number;
  lng: number;
  speed?: number;
  speedKmh: number;
  heading?: number;
  headingDeg: number;
  driverStatus: DriverPresenceStatus;
  updatedAt: number;
  timestamp: number;
  updatedBy?: string;
}

function normalizeRtdbLocation(
  busId: string,
  raw: Record<string, unknown> | null,
): LiveBusLocationPayload | null {
  if (!raw) return null;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const rawSpeed = Number(raw.speedKmh ?? raw.speed ?? 0);
  const rawHeading = Number(raw.headingDeg ?? raw.heading ?? 0);
  const rawTs = Number(raw.updatedAt ?? raw.timestamp ?? Date.now());
  const rawStatus = raw.driverStatus;
  const driverStatus: DriverPresenceStatus =
    rawStatus === 'active' ||
    rawStatus === 'online' ||
    rawStatus === 'stale' ||
    rawStatus === 'offline'
      ? rawStatus
      : 'active';

  return {
    busId: typeof raw.busId === 'string' && raw.busId ? raw.busId : busId,
    busCode: typeof raw.busCode === 'string' ? raw.busCode : undefined,
    lat,
    lng,
    speed: Number.isFinite(rawSpeed) ? Math.max(0, Math.round(rawSpeed)) : 0,
    speedKmh: Number.isFinite(rawSpeed) ? Math.max(0, Math.round(rawSpeed)) : 0,
    heading: Number.isFinite(rawHeading) ? Math.round(rawHeading) : 0,
    headingDeg: Number.isFinite(rawHeading) ? Math.round(rawHeading) : 0,
    driverStatus,
    updatedAt: Number.isFinite(rawTs) ? rawTs : Date.now(),
    timestamp: Number.isFinite(rawTs) ? rawTs : Date.now(),
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

/**
 * Computes straight-line road-adjusted distance (km) and ETA minutes to a target stop.
 */
export function calculateEtaMinutesToStop(
  busCoords: Coordinates,
  stopCoords: Coordinates,
  speedKmh?: number,
): { distanceKm: number; etaMinutes: number } {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthKm = 6371;
  const dLat = toRad(stopCoords.lat - busCoords.lat);
  const dLng = toRad(stopCoords.lng - busCoords.lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(busCoords.lat)) *
      Math.cos(toRad(stopCoords.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const roadFactor = 1.26; // Urban street network multiplier
  const distanceKm = Number((earthKm * c * roadFactor).toFixed(2));
  const effectiveSpeedKmh =
    typeof speedKmh === 'number' && speedKmh >= 8 ? speedKmh : 22;
  const etaMinutes =
    distanceKm <= 0.12
      ? 1
      : Math.max(1, Math.round((distanceKm / effectiveSpeedKmh) * 60));
  return { distanceKm, etaMinutes };
}

function isValidRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'driver' || value === 'parent';
}

/* ==========================================================================
   Authentication & Role Lookup (Firebase Auth + Firestore users/{uid})
   ========================================================================== */

export async function fetchUserRole(uid: string): Promise<UserRole | null> {
  if (!isFirebaseConfigured || !uid) return null;
  const userSnap = await getDoc(doc(db, 'users', uid));
  if (!userSnap.exists()) return null;
  const rawRole = userSnap.data()?.role;
  return isValidRole(rawRole) ? rawRole : null;
}

export async function fetchUserProfile(
  uid: string,
  fallbackEmail?: string | null,
  fallbackName?: string | null,
): Promise<FirebaseUserProfile | null> {
  if (!isFirebaseConfigured || !uid) return null;
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  const data = snap.data();
  if (!isValidRole(data.role)) return null;

  return {
    uid,
    role: data.role,
    name:
      typeof data.name === 'string' && data.name.trim()
        ? data.name.trim()
        : fallbackName?.trim() || 'Transport User',
    email:
      typeof data.email === 'string' && data.email.trim()
        ? data.email.trim()
        : fallbackEmail?.trim() || '',
    assignedBusId:
      typeof data.assignedBusId === 'string' ? data.assignedBusId : undefined,
    studentId: typeof data.studentId === 'string' ? data.studentId : undefined,
  };
}

export async function signInUser(
  email: string,
  password: string,
): Promise<FirebaseUserProfile> {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase credentials are not configured in .env.');
  }
  const credential = await signInWithEmailAndPassword(
    auth,
    email.trim(),
    password,
  );
  const profile = await fetchUserProfile(
    credential.user.uid,
    credential.user.email,
    credential.user.displayName,
  );
  if (!profile) {
    throw new Error(
      `Signed in, but no valid role document found at Firestore users/${credential.user.uid}.`,
    );
  }
  return profile;
}

export async function signOutUser(): Promise<void> {
  if (!isFirebaseConfigured) return;
  try {
    await signOut(auth);
  } catch {
    // Ignore transient signOut failures when not signed into Firebase Auth
  }
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase credentials are not configured.');
  }
  await sendPasswordResetEmail(auth, email.trim());
}

export function subscribeToAuthState(
  callback: (user: User | null) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) {
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

/* ==========================================================================
   Cloud Firestore (Buses, Routes & Student Attendance)
   ========================================================================== */

export async function fetchBusesFromFirestore(): Promise<Bus[]> {
  if (!isFirebaseConfigured) return [];
  const snap = await getDocs(collection(db, 'buses'));
  return snap.docs.map((d) => ({
    ...(d.data() as Bus),
    id: d.id,
  }));
}

export function subscribeBusesFromFirestore(
  onData: (buses: Bus[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return () => {};
  return onSnapshot(
    collection(db, 'buses'),
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as Bus),
        id: d.id,
      }));
      onData(items);
    },
    (err) => {
      onError?.(err);
    },
  );
}

export async function upsertBusInFirestore(
  bus: Partial<Bus> & { id: string },
): Promise<void> {
  if (!isFirebaseConfigured) return;
  await setDoc(
    doc(db, 'buses', bus.id),
    { ...bus, updatedAt: Date.now() },
    { merge: true },
  );
}

export async function removeBusFromFirestore(busId: string): Promise<void> {
  if (!isFirebaseConfigured) return;
  await deleteDoc(doc(db, 'buses', busId));
}

export async function fetchRoutesFromFirestore(): Promise<RouteRecordDoc[]> {
  if (!isFirebaseConfigured) return [];
  const snap = await getDocs(collection(db, 'routes'));
  return snap.docs.map((d) => ({
    ...(d.data() as RouteRecordDoc),
    id: d.id,
  }));
}

export function subscribeRoutesFromFirestore(
  onData: (routes: RouteRecordDoc[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return () => {};
  return onSnapshot(
    collection(db, 'routes'),
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as RouteRecordDoc),
        id: d.id,
      }));
      onData(items);
    },
    (err) => {
      onError?.(err);
    },
  );
}

export async function upsertRouteInFirestore(
  route: RouteRecordDoc,
): Promise<void> {
  if (!isFirebaseConfigured) return;
  await setDoc(
    doc(db, 'routes', route.id),
    { ...route, updatedAt: Date.now() },
    { merge: true },
  );
}

export async function recordQrAttendanceInFirestore(
  input: RecordQrAttendanceInput,
): Promise<AttendanceLogRecord> {
  const todayDate = new Date().toISOString().slice(0, 10);
  const now = Date.now();
  const payload = {
    studentId: input.studentId,
    studentName: input.studentName,
    busId: input.busId,
    stopName: input.stopName,
    status: input.status,
    markedBy: input.markedBy,
    markedByName: input.markedByName ?? input.markedBy,
    updatedBy: input.markedByName ?? input.markedBy,
    date: todayDate,
    source: input.source ?? 'qr_scan',
    timestamp: serverTimestamp(),
    updatedAt: now,
  };

  if (!isFirebaseConfigured) {
    return {
      id: `att-local-${now}-${Math.random().toString(36).slice(2, 6)}`,
      studentId: input.studentId,
      studentName: input.studentName,
      busId: input.busId,
      stopName: input.stopName,
      status: input.status,
      markedBy: input.markedBy,
      markedByName: input.markedByName ?? input.markedBy,
      timestamp: now,
      date: todayDate,
      source: input.source ?? 'qr_scan',
    };
  }

  const docRef = await addDoc(collection(db, 'attendance'), payload);
  return {
    id: docRef.id,
    studentId: input.studentId,
    studentName: input.studentName,
    busId: input.busId,
    stopName: input.stopName,
    status: input.status,
    markedBy: input.markedBy,
    markedByName: input.markedByName ?? input.markedBy,
    timestamp: now,
    date: todayDate,
    source: input.source ?? 'qr_scan',
  };
}

export async function markStudentAttendanceInFirestore(
  input: Omit<StudentAttendanceDoc, 'id' | 'updatedAt'>,
): Promise<StudentAttendanceDoc> {
  const id = `${input.date}_${input.studentId}`;
  const now = Date.now();
  const payload: StudentAttendanceDoc = {
    ...input,
    id,
    updatedAt: now,
  };
  if (isFirebaseConfigured) {
    await setDoc(
      doc(db, 'attendance', id),
      {
        ...payload,
        source: input.source ?? 'manual',
        timestamp: serverTimestamp(),
      },
      { merge: true },
    );
  }
  return payload;
}

export async function fetchAttendanceRecordsFromFirestore(
  date: string,
  busId?: string,
): Promise<StudentAttendanceDoc[]> {
  if (!isFirebaseConfigured) return [];
  const constraints: QueryConstraint[] = [where('date', '==', date)];
  if (busId) {
    constraints.push(where('busId', '==', busId));
  }
  const snap = await getDocs(query(collection(db, 'attendance'), ...constraints));
  return snap.docs.map((d) => ({
    ...(d.data() as StudentAttendanceDoc),
    id: d.id,
  }));
}

export function subscribeAttendanceFromFirestore(
  date: string,
  onData: (records: AttendanceLogRecord[]) => void,
  busId?: string,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return () => {};
  const constraints: QueryConstraint[] = [where('date', '==', date)];
  if (busId) {
    constraints.push(where('busId', '==', busId));
  }
  return onSnapshot(
    query(collection(db, 'attendance'), ...constraints),
    (snap) => {
      const records = snap.docs
        .map((d) =>
          mapAttendanceDocToRecord(
            d.id,
            d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
          ),
        )
        .sort((a, b) => b.timestamp - a.timestamp);
      onData(records);
    },
    (err) => {
      onError?.(err);
    },
  );
}

export function subscribeToStudentAttendance(
  studentId: string,
  onData: (records: AttendanceLogRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured || !studentId) return () => {};
  return onSnapshot(
    query(collection(db, 'attendance'), where('studentId', '==', studentId)),
    (snap) => {
      const records = snap.docs
        .map((d) =>
          mapAttendanceDocToRecord(
            d.id,
            d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
          ),
        )
        .sort((a, b) => b.timestamp - a.timestamp);
      onData(records);
    },
    (err) => {
      onError?.(err);
    },
  );
}

export function subscribeToRecentAttendance(
  onData: (records: AttendanceLogRecord[]) => void,
  maxItems = 50,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return () => {};
  return onSnapshot(
    query(collection(db, 'attendance'), limit(120)),
    (snap) => {
      const records = snap.docs
        .map((d) =>
          mapAttendanceDocToRecord(
            d.id,
            d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
          ),
        )
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, maxItems);
      onData(records);
    },
    (err) => {
      onError?.(err);
    },
  );
}

/* ==========================================================================
   Realtime Database (Live GPS Locations: locations/{busId})
   ========================================================================== */

export async function updateBusLocation(
  busId: string,
  lat: number,
  lng: number,
  speed?: number,
  heading?: number,
): Promise<void> {
  if (!isFirebaseConfigured || !busId) return;
  const now = Date.now();
  const normalizedSpeed =
    typeof speed === 'number' && Number.isFinite(speed)
      ? Math.max(0, Math.round(speed))
      : 0;
  const normalizedHeading =
    typeof heading === 'number' && Number.isFinite(heading)
      ? Math.round(heading)
      : 0;

  await set(ref(rtdb, `locations/${busId}`), {
    busId,
    lat,
    lng,
    speed: normalizedSpeed,
    speedKmh: normalizedSpeed,
    heading: normalizedHeading,
    headingDeg: normalizedHeading,
    driverStatus: 'active',
    updatedAt: now,
    timestamp: now,
  });
}

export function subscribeToBusLocation(
  busId: string,
  callback: (location: LiveBusLocationPayload | null) => void,
  onError?: (error: Error) => void,
): () => void {
  if (!isFirebaseConfigured || !busId) return () => {};
  const busRef = ref(rtdb, `locations/${busId}`);
  return onValue(
    busRef,
    (snapshot) => {
      const raw = snapshot.val() as Record<string, unknown> | null;
      callback(normalizeRtdbLocation(busId, raw));
    },
    (err) => {
      onError?.(err);
    },
  );
}

export async function publishBusLocationToRtdb(
  busId: string,
  payload: Omit<LiveBusLocationPayload, 'busId' | 'updatedAt'>,
): Promise<void> {
  if (!isFirebaseConfigured || !busId) return;
  const updatedAt = payload.timestamp || Date.now();
  await set(ref(rtdb, `locations/${busId}`), {
    ...payload,
    busId,
    speed: payload.speedKmh,
    heading: payload.headingDeg,
    updatedAt,
  });
}

export function subscribeAllBusLocationsRtdb(
  onUpdate: (locations: Record<string, LiveBusLocationPayload>) => void,
  onError?: (error: Error) => void,
): () => void {
  if (!isFirebaseConfigured) return () => {};
  const locationsRef = ref(rtdb, 'locations');
  return onValue(
    locationsRef,
    (snapshot) => {
      const rawMap = snapshot.val() as Record<
        string,
        Record<string, unknown>
      > | null;
      const result: Record<string, LiveBusLocationPayload> = {};
      if (rawMap) {
        Object.entries(rawMap).forEach(([key, val]) => {
          const parsed = normalizeRtdbLocation(key, val);
          if (parsed) {
            result[key] = parsed;
          }
        });
      }
      onUpdate(result);
    },
    (err) => {
      onError?.(err);
    },
  );
}

export function subscribeBusLocationRtdb(
  busId: string,
  onUpdate: (location: LiveBusLocationPayload | null) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribeToBusLocation(busId, onUpdate, onError);
}

/* ==========================================================================
   Cloud Firestore Geofencing Notifications (notifications collection)
   ========================================================================== */

export interface CreateGeofenceNotificationInput {
  busId: string;
  busCode?: string;
  stopId?: string;
  stopName: string;
  type: GeofenceNotificationType;
  message: string;
  distanceMeters?: number;
  tripId?: string;
}

function normalizeGeofenceType(raw: unknown): GeofenceNotificationType {
  return raw === 'arrived' ? 'arrived' : 'approaching';
}

function mapNotificationDocToRecord(
  id: string,
  data: Record<string, unknown>,
): GeofenceNotificationRecord {
  return {
    id,
    busId: typeof data.busId === 'string' ? data.busId : '',
    busCode: typeof data.busCode === 'string' ? data.busCode : undefined,
    stopId: typeof data.stopId === 'string' && data.stopId ? data.stopId : undefined,
    stopName:
      typeof data.stopName === 'string' && data.stopName
        ? data.stopName
        : 'Route Stop',
    type: normalizeGeofenceType(data.type),
    message: typeof data.message === 'string' ? data.message : '',
    distanceMeters:
      typeof data.distanceMeters === 'number' && Number.isFinite(data.distanceMeters)
        ? Math.round(data.distanceMeters)
        : undefined,
    tripId: typeof data.tripId === 'string' && data.tripId ? data.tripId : undefined,
    timestamp: resolveFirestoreTimestampMs(data.timestamp, data.updatedAt),
  };
}

export function buildGeofenceNotificationDocId(
  busId: string,
  tripId: string,
  stopIdOrName: string,
): string {
  const safeBus = busId.replace(/[^a-zA-Z0-9_-]/g, '-');
  const safeTrip = tripId.replace(/[^a-zA-Z0-9_-]/g, '-');
  const safeStop = stopIdOrName.replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${safeBus}__${safeTrip}__${safeStop}`;
}

export async function createGeofenceNotificationInFirestore(
  input: CreateGeofenceNotificationInput,
): Promise<GeofenceNotificationRecord> {
  const todayDate = new Date().toISOString().slice(0, 10);
  const now = Date.now();
  const tripKey = input.tripId || todayDate;
  const docId = buildGeofenceNotificationDocId(
    input.busId,
    tripKey,
    input.stopId || input.stopName,
  );

  if (isFirebaseConfigured) {
    await setDoc(doc(db, 'notifications', docId), {
      busId: input.busId,
      busCode: input.busCode ?? input.busId,
      stopId: input.stopId ?? '',
      stopName: input.stopName,
      type: input.type,
      message: input.message,
      distanceMeters: input.distanceMeters ?? null,
      tripId: tripKey,
      timestamp: serverTimestamp(),
      updatedAt: now,
    });
  }

  return {
    id: docId,
    busId: input.busId,
    busCode: input.busCode ?? input.busId,
    stopId: input.stopId,
    stopName: input.stopName,
    type: input.type,
    message: input.message,
    distanceMeters: input.distanceMeters,
    tripId: tripKey,
    timestamp: now,
  };
}

export function subscribeToNotifications(
  onData: (records: GeofenceNotificationRecord[]) => void,
  busId?: string,
  maxItems = 40,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return () => {};
  const q = busId
    ? query(collection(db, 'notifications'), where('busId', '==', busId))
    : query(collection(db, 'notifications'), limit(120));

  return onSnapshot(
    q,
    (snap) => {
      const records = snap.docs
        .map((d) =>
          mapNotificationDocToRecord(
            d.id,
            d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
          ),
        )
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, maxItems);
      onData(records);
    },
    (err) => {
      onError?.(err);
    },
  );
}
