# School Transport Operations, Route Optimisation & Live ETA Platform

Frontend web application built with **Vite + React + TypeScript (strict)**, **Ant Design v6**, **Zustand**, **MapLibre GL JS**, and **React Router DOM**.

All modules run with shared real-time Zustand state centered around **Vidya Niketan Public School** (Bengaluru) across **2 campuses**, **7 buses**, **8 drivers**, **26 stops**, and **40 students**, with Indian Rupee (`₹`) billing and Razorpay Test Mode checkout simulation.

## Implemented Modules & Routes

1. **Login, OTP Password Reset & RBAC (`/login`, `/forgot-password`)**
   - Role selector cards for **Admin**, **Driver**, and **Parent** with one-click demo credential autofill.
   - **Forgot Password** 3-step OTP verification flow (`123456` demo OTP).
   - Strict **RBAC route guards** (`ProtectedRoute.tsx`): Admin → `/admin/*`, Driver → `/driver/*`, Parent → `/parent/*`.
   - **Secure Logout** in every portal header/bar + floating **DEV** quick role switcher pill.

2. **Admin Portal (`/admin`, `/admin/control-tower`, `/admin/fleet`, `/admin/payments`, `/admin/ai-optimisation`, `/admin/safety`, `/admin/trip-history`)**
   - **Admin Dashboard (`/admin`):** Executive welcome banner, 5 KPI summary cards, 60/40 Live Fleet Mini-Map + Priority Action Center (SOS, delays, deviations, stale GPS, privacy queue), Payment Summary bar (`₹`), Fuel & Maintenance snapshot, and recent 5 Audit Logs.
   - **Control Tower (`/admin/control-tower`):** Fullscreen MapLibre fleet view with floating glassmorphism Live Fleet (`All | Active | Stale | Offline` filters + debounced search) & Route Comparison panels and real-time delay notifications.
   - **Drivers, Students & Routes (`/admin/fleet`):** Driver management table (add/edit/assign, licence status, availability toggle, connectivity + relative `last seen`), debounced Student search & registration with hard capacity limit enforcement (`assigned <= capacity`), and Route/Stop editing.
   - **Payment Reports (`/admin/payments`):** Paid/Pending/Overdue breakdown in `₹`, debounced search + Month/Bus/Status filters, Digital Receipt viewer, and **Export CSV**.
   - **AI & ML Studio (`/admin/ai-optimisation`):** `Naive/Original` vs `OR-Tools Optimised` map comparison + **Approve & Apply Route**, distance/fuel/time savings, Bus Capacity Optimisation bars with unassigned stop allocation, and ML vs Baseline ETA & MAE comparison (`1.4 min` vs `4.3 min`).
   - **Privacy & Audit Drawers:** Filterable Location Access Logs table (`pageSize: 10`) and Parent Deletion Requests queue (**Approve & Purge**).

3. **Interactive Map Layers, Google Maps Deep Links & 360° Street View (`MapCanvas.tsx`)**
   - **5 Switchable Map Modes:** **Street** (OpenStreetMap), **Satellite** (Esri World Imagery), **Hybrid** (Imagery + Labels), **Dark** (CartoDB Dark Matter), and **Terrain** (OpenTopoMap) without resetting bus markers or routes.
   - **Overlays & Direct Google Maps Actions:** Toggle **Traffic**, pulsing **Geofences**, distinct per-bus **Routes**, **Open in Google Maps**, empty-spot coordinate pins, Stop **Get Directions**, Driver **Navigate Next Stop in Google Maps**, and **360° Street View** (`VITE_GOOGLE_MAPS_API_KEY` embed ready).

4. **Driver Presence & Offline GPS Queue (`/driver`, `/admin`, `/parent`)**
   - Real-time `active`, `online`, `stale` (>30s telemetry gap), and `offline` states with color-coded presence badges and dimmed/tagged `STALE` / `OFFLINE` map markers.
   - **Driver Portal (`/driver`):** Mobile-first frame with header presence toggle (**Active (Sharing Live)** / **Online (Idle)** / **Offline**), offline warning banner showing queued ping count, local `offlineGpsQueue` buffering while offline during a trip, and **Reconnect & Sync** toast + history flush.
   - **Parent Portal (`/parent`):** Calm inline fallback ETA banners inside the ETA card when the assigned bus goes **Stale** or **Offline**.

5. **Parent Portal & Online Payments (`/parent`, `/parent/tracker`, `/parent/payments`)**
   - **Parent Dashboard (`/parent`):** Child & bus hero card, live ETA & compact MapLibre preview (`Expand Map`), Fee Status, **Skip Pickup Today**, **Student QR Pass** modal, and recent 3 notifications.
   - **Live Tracker (`/parent/tracker`):** Tracks only the logged-in parent's child's active bus with **No Active Trip** preview switch, vertical timeline, Notification Center, and **Request Location Data Deletion** modal.
   - **Online Payments (`/parent/payments`):** Monthly (`₹2,400`) & Yearly (`₹24,000`) plans, Payment History ledger, printable/downloadable Digital Receipts, and **Razorpay Test Mode** checkout modal (`VITE_RAZORPAY_KEY_ID` placeholder in `.env.example`).

6. **English & Tamil (தமிழ்) i18n, Dark/Light Theme & Multi-School Management**
   - **EN / தமிழ் Toggle:** Clean translation dictionary in `src/i18n/translations.ts`.
   - **Dark / Light Theme:** Ant Design `defaultAlgorithm` / `darkAlgorithm` persisted in `localStorage` alongside dark/light map tiles.
   - **Multi-School Support:** Admin header School Switcher (`Main Campus` / `North Wing`) + **Manage Schools** modal.

7. **Reliability & Performance Optimizations**
   - **Error Boundaries:** Global router boundary + compact per-map WebGL recovery boundary (`ErrorBoundary.tsx`).
   - **Route Code Splitting & Vendor Chunking:** `React.lazy()` + `<Suspense>` on portal routes plus Vite/Rolldown `manualChunks` splitting (`react-vendor`, `antd-icons`, `antd-vendor`, `maplibre-gl`).
   - **Render & Input Optimizations:** Isolated `RelativeTime` leaf timers, `React.memo` components, debounced searches (`useDebouncedValue`), throttled simulator triggers (`useThrottledCallback`), memoized GeoJSON layers, and paginated `<Table>` views (`pageSize: 10`).

8. **Advanced Safety, Simulation, Seat Map, Leave & Search Modules (`Simulated Demo Data`)**
   - **Driver Safety & Overspeed Analytics (`/admin/safety`):** Live simulated speed (`km/h`), school-zone overspeed alerts (`>40 km/h`) on Control Tower & map popup, and 0–100 Driver Safety Score cards combining overspeed events, harsh braking, and route deviations.
   - **What-If Breakdown Sandbox (`/admin/ai-optimisation`):** Simulate bus breakdown or road block at a stop, preview backup bus detour lines, distance delta, and seat capacity checks, then commit via **Approve Reassignment**.
   - **Trip Playback Scrubber (`/admin/trip-history`):** Completed trip timeline replay with Play/Pause, `1x / 2x / 4x` speed selector, scrubber slider, stop arrival timestamps, and visual late-GPS markers (`!`).
   - **Interactive 2×2 Bus Cabin Seat Map (`/admin/fleet`):** Clickable numbered seat grid (Driver at front, central aisle, green Available / blue Occupied tooltip / orange Selected) preventing over-capacity allocations visually.
   - **Parent Self-Service "Skip Pickup Today" (`/parent`, `/driver`, `/admin`):** Parents toggle **Mark Child Absent Today** (with optional date/reason), immediately greying out the student in the Driver stop checklist with a **Skipped by Parent** badge and updating Admin's **Skipped Today** counter.
   - **Global Admin Command Palette (`Ctrl+K` / `Cmd+K`):** Instant search modal across Buses, Students, Drivers, Routes/Stops, and Receipts from anywhere in Admin.

## Running Locally

```powershell
cd school-transport-ui
npm install
npm run dev
```

Open `http://localhost:5173/`.

### Verification Commands

```powershell
cd school-transport-ui
npx tsc --noEmit -p tsconfig.app.json
npx tsc --noEmit -p tsconfig.node.json
npm run lint    # oxlint
npm run build   # strict tsc -b && vite build
```
