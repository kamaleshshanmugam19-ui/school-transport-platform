import { ref, set } from 'firebase/database';
import { doc, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured, rtdb } from '../lib/firebase';

export interface SeedResultSummary {
  locations: number;
  buses: number;
  routes: number;
  attendance: number;
}

/**
 * Temporary development helper to populate Cloud Firestore (buses, routes, attendance)
 * and Realtime Database (locations) with Thuraiyur sample transport records.
 */
export async function seedTransportData(): Promise<SeedResultSummary> {
  if (!isFirebaseConfigured) {
    throw new Error(
      'Firebase credentials are not configured in .env. Add VITE_FIREBASE_* keys first.',
    );
  }

  const now = Date.now();
  const todayDate = new Date().toISOString().slice(0, 10);

  const locationSeeds = [
    {
      id: 'BUS-01',
      lat: 11.1404,
      lng: 78.5919,
      speed: 32,
      heading: 45,
      status: 'active' as const,
    },
    {
      id: 'BUS-02',
      lat: 11.1325,
      lng: 78.5842,
      speed: 26,
      heading: 120,
      status: 'active' as const,
    },
    {
      id: 'BUS-03',
      lat: 11.1510,
      lng: 78.6030,
      speed: 0,
      heading: 0,
      status: 'online' as const,
    },
  ];

  const busSeeds = [
    {
      id: 'BUS-01',
      busNumber: 'BUS-01',
      code: 'BUS-01',
      routeId: 'ROUTE-A',
      routeName: 'Thuraiyur Town North Loop',
      driverName: 'Rajesh Kumar',
      capacity: 36,
      status: 'active',
      schoolId: 'school-01',
      coordinates: { lat: 11.1404, lng: 78.5919 },
      speedKmh: 32,
      headingDeg: 45,
      updatedAt: now,
    },
    {
      id: 'BUS-02',
      busNumber: 'BUS-02',
      code: 'BUS-02',
      routeId: 'ROUTE-B',
      routeName: 'Thuraiyur South Bypass',
      driverName: 'Suresh Babu',
      capacity: 32,
      status: 'active',
      schoolId: 'school-01',
      coordinates: { lat: 11.1325, lng: 78.5842 },
      speedKmh: 26,
      headingDeg: 120,
      updatedAt: now,
    },
    {
      id: 'BUS-03',
      busNumber: 'BUS-03',
      code: 'BUS-03',
      routeId: 'ROUTE-A',
      routeName: 'Thuraiyur Town North Loop',
      driverName: 'Vikram Shetty',
      capacity: 28,
      status: 'online',
      schoolId: 'school-01',
      coordinates: { lat: 11.1510, lng: 78.6030 },
      speedKmh: 0,
      headingDeg: 0,
      updatedAt: now,
    },
  ];

  const routeSeeds = [
    {
      id: 'ROUTE-A',
      routeName: 'Thuraiyur Town North Loop',
      name: 'Thuraiyur Town North Loop',
      busId: 'BUS-01',
      schoolId: 'school-01',
      stops: [
        {
          id: 'STOP-A1',
          name: 'Thuraiyur Main Bus Stand',
          lat: 11.1404,
          lng: 78.5919,
          time: '07:35 AM',
        },
        {
          id: 'STOP-A2',
          name: 'Perumal Malai Foothills',
          lat: 11.1462,
          lng: 78.5975,
          time: '07:48 AM',
        },
        {
          id: 'STOP-A3',
          name: 'Vellakkalpatti Junction',
          lat: 11.1510,
          lng: 78.6030,
          time: '08:02 AM',
        },
      ],
      updatedAt: now,
    },
    {
      id: 'ROUTE-B',
      routeName: 'Thuraiyur South Bypass',
      name: 'Thuraiyur South Bypass',
      busId: 'BUS-02',
      schoolId: 'school-01',
      stops: [
        {
          id: 'STOP-B1',
          name: 'Musiri Road Arch',
          lat: 11.1325,
          lng: 78.5842,
          time: '07:40 AM',
        },
        {
          id: 'STOP-B2',
          name: 'Trichy Bypass Cross',
          lat: 11.1288,
          lng: 78.5924,
          time: '07:55 AM',
        },
      ],
      updatedAt: now,
    },
  ];

  const attendanceSeeds = [
    {
      id: 'STU-101',
      studentId: 'STU-101',
      studentName: 'Kavin Raj',
      busId: 'BUS-01',
      stopId: 'STOP-A1',
      date: todayDate,
      status: 'boarded',
      updatedBy: 'Seed Utility',
      updatedAt: now,
    },
    {
      id: 'STU-102',
      studentId: 'STU-102',
      studentName: 'Meera Krishnan',
      busId: 'BUS-02',
      stopId: 'STOP-B1',
      date: todayDate,
      status: 'waiting',
      updatedBy: 'Seed Utility',
      updatedAt: now,
    },
  ];

  await Promise.all([
    ...locationSeeds.map((loc) =>
      set(ref(rtdb, `locations/${loc.id}`), {
        busId: loc.id,
        lat: loc.lat,
        lng: loc.lng,
        speed: loc.speed,
        speedKmh: loc.speed,
        heading: loc.heading,
        headingDeg: loc.heading,
        status: loc.status,
        driverStatus: loc.status,
        updatedAt: now,
        timestamp: now,
      }),
    ),
    ...busSeeds.map((bus) =>
      setDoc(doc(db, 'buses', bus.id), bus, { merge: true }),
    ),
    ...routeSeeds.map((route) =>
      setDoc(doc(db, 'routes', route.id), route, { merge: true }),
    ),
    ...attendanceSeeds.map((att) =>
      setDoc(doc(db, 'attendance', att.id), att, { merge: true }),
    ),
  ]);

  return {
    locations: locationSeeds.length,
    buses: busSeeds.length,
    routes: routeSeeds.length,
    attendance: attendanceSeeds.length,
  };
}
