# Flaster (`flaster.ae`) — Technical Handoff & Operations Guide

> **ملخص عربي سريع (Arabic Summary)**
> **فلاستر (`flaster.ae`)** هي منصة إماراتية (PWA) لربط المطاعم والمخابز بالعملاء لشراء الفائض الغذائي والعروض اليومية المخفّضة في رأس الخيمة والإمارات.
> - **آلية الدفع والاستلام الحالية:** الدفع يتم **مباشرةً عند المطعم (كاش أو جهاز بطاقة المطعم)** — الدفع الإلكتروني داخل التطبيق والتوصيل عبر شركات خارجية معطّلان حالياً (`ONLINE_PAYMENTS_ENABLED=false`). يمكن لكل مطعم اختيارياً تفعيل **توصيله الخاص** برسوم توصيل يحددها بنفسه. لا توجد أي حسابات أو سطور ضريبة قيمة مضافة (VAT/TRN) في التطبيق أو الإيصالات أو التقارير.
> - **الحسابات والصلاحيات:** حسابات المدراء محصورة فقط في البريدين `aisha666668887777@gmail.com` و `flaster.ae@gmail.com` (مع التحقق من البريد الإلكتروني). بيانات المطاعم الخاصة (IBAN، الهاتف، البريد، العمولة، المبيعات) معزولة في `/merchants_private` ولا تظهر للعملاء.
> - **إشعارات المطاعم:** البريد الإلكتروني لتنبيهات الطلبات **إجباري** عند إضافة أي مطعم جديد، ويظهر طلب إذن إشعارات المتصفح تلقائياً فور تسجيل دخول صاحب المطعم (بالإضافة إلى شريط التنبيه الدائم أعلى بوابة المطعم).
> - **النشر والتحديث:** يستضاف المشروع على **Render** مع تحديث تلقائي لتطبيق الويب (PWA Service Worker)، ويظهر رقم الإصدار (`v1.5.0`) وزر التحقق اليدوي من التحديثات في **إعدادات الأدمن فقط** (مخفي عن العملاء).
> - **تنبيه أمني:** لا يحتوي هذا الملف على أي مفاتيح سرية أو كلمات مرور. جميع المفاتيح تُحفظ فقط في لوحة **Render → Environment**.

---

## 1. Purpose & Core User Flows

**Flaster** is a bilingual (Arabic RTL & English LTR) Progressive Web App (PWA) for rescuing daily surplus meals and discounted restaurant deals across Ras Al Khaimah and the UAE.

### Current Business Model (v1.5.0)
- **No in-app online payments:** All payment routes (`/api/payments/*`, `/api/ziina/*`, subscriptions, webhooks) are locked behind `ONLINE_PAYMENTS_ENABLED=false` and return HTTP `410 Gone`.
- **No VAT / tax lines:** All VAT/TRN code, settings switches, receipt tax lines, and CSV tax columns have been completely removed. Receipts are simple electronic receipts showing item subtotal, optional restaurant delivery fee, any loyalty points discount, and total payable at the restaurant or on delivery.
- **Pay at Restaurant:** Customers reserve meals in the app, receive an instant digital receipt and 6-digit pickup code, and pay directly at the restaurant (cash or the restaurant's own physical card terminal).
- **Pickup + Optional Restaurant-Own Delivery:** Pickup is always available. Individual restaurants can optionally enable **their own delivery** inside their portal (`MerchantWorkspace → Settings`), set their delivery fee and minimum order, and toggle delivery per dish. Checkout clearly states *"Delivery is provided by the restaurant."* Commission is calculated strictly on the **food subtotal** (never on the restaurant's delivery fee).
- **Monthly Commission Invoicing:** Because customers pay restaurants directly, Flaster tracks food sales, commission rate (platform default or per-restaurant override), and customer loyalty point discounts in `/transaction_ledger` and `/monthly_invoices` so founders can export monthly statements (CSV / Printable PDF) and invoice each restaurant.

### Core User Flows
1. **Customer:** Browse Surplus / Deals → Filter by region, category, map, or search → Add to Cart → Sign in (Google with account chooser, or Email + 6-digit verification code; session persists in IndexedDB/localStorage) → Choose Pickup (or Restaurant-Own Delivery if enabled) → Confirm Order → Receive Digital Receipt → Track live order status (`Placed` → `Accepted` → `Preparing` → `Ready` / `Out for delivery` → `Completed`) from the sticky active-order bar or **My Orders**. Customers can cancel only while status is `placed` (before the restaurant accepts).
2. **Restaurant (Merchant Portal):** Sign in with username + 6-digit PIN (legacy 8-digit PINs still accepted; 90-day *"Stay signed in on this device"* persistence) → Browser automatically prompts for notification permission right after login and subscribes the device to Web Push (with a persistent top **Notifications OFF** warning banner as backup, including iPhone Add to Home Screen instructions) → Manage menu/surplus items → Accept and advance live orders → Configure restaurant-own delivery settings or change 6-digit PIN.
3. **Founders Admin Dashboard:** Strictly restricted to verified allowlisted admin emails → View real **Customer Insights** (Today / 7d / 30d visits, funnel, searches, peak hours, slowest restaurant response times), manage real **Users & Loyalty Points**, add/edit **Merchants** (using interactive map pin picker; **Restaurant Alert Email is strictly required** when adding a restaurant), manage **Regions & Categories**, review **Monthly Commission Statements & CSV/PDF Exports**, monitor **Notification Health** (`Notifications OFF` warning badges & failed delivery logs), moderate social follow claims, and check/trigger **App Version (`v1.5.0`)** updates inside **Admin Settings** (hidden from the customer footer).

---

## 2. Tech Stack & Repository Map

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons, Leaflet (OpenStreetMap) |
| Backend | Node.js + Express (`server.ts`, `src/server/app.ts`) running via `tsx` on port `3000` (or Render `$PORT`) |
| Auth & Database | Firebase Authentication (Google + Email OTP) + Cloud Firestore + Firebase Admin SDK |
| Notifications | W3C Web Push (`web-push` with VAPID keys) + Required Email fallback via Resend (`RESEND_API_KEY` + `EMAIL_FROM`) |
| Analytics | Privacy-safe daily Firestore counters (`/analytics_daily/{YYYY-MM-DD}`) + Google Analytics 4 (`G-J38SD2XS3F`) |
| PWA & Offline | Custom Service Worker (`public/sw.js`) + update watcher (`src/pwa/registerPwaUpdates.ts`) |

### Key Files & Folders
- `server.ts` — Express server entry point (dev Vite middleware + production static build).
- `src/server/app.ts` — Express app wiring, security headers, API route registration, rate-limited admin error alerts (500s only, grouped every 30 min; 410 disabled routes never trigger alerts).
- `src/server/adminAuth.ts` & `src/server/authRoutes.ts` — Firebase token verification, admin email allowlist, 6-digit restaurant PIN hashing (`scrypt`), required `notificationEmail` validation on merchant creation, Firestore-persisted brute-force lockouts (`merchant_login_attempts`), 90-day HMAC portal tokens, PIN change, session restore.
- `src/server/orderService.ts` & `src/server/orderRoutes.ts` — Order creation, validation (including optional restaurant delivery), workflow transitions (`acceptedAt` tracking), cancellation.
- `src/server/financeService.ts` & `src/server/financeRoutes.ts` — Platform settings (business name, support phone, commission, loyalty settings), merchant delivery settings, monthly commission invoicing, transaction ledger.
- `src/server/emailService.ts` — Transactional email via Resend (`RESEND_API_KEY` + `EMAIL_FROM`, also accepts `RESEND_FROM_EMAIL` as fallback) or optional SMTP; rate-limited admin error alerts; verification emails; restaurant fallback order alerts.
- `src/server/pushNotificationService.ts` & `src/server/pushRoutes.ts` — Web Push + Email fallback delivery, `merchant-health` endpoint, accurate failure logging.
- `src/server/analyticsService.ts` & `src/server/analyticsRoutes.ts` — Aggregated daily counter ingestion (`POST /api/analytics/track`), Admin insights queries, real `/users` listing, admin loyalty point adjustment with audit log.
- `src/server/regionRoutes.ts` & `src/server/categoryRoutes.ts` — Admin-protected Regions & Categories management.
- `src/server/paymentRoutes.ts`, `src/server/ziinaRoutes.ts`, `src/server/deliveryRoutes.ts` — Disabled behind `ONLINE_PAYMENTS_ENABLED=false` (return `410 Gone`).
- `src/App.tsx` — Main SPA state, auth/profile hydration, merchant 90-day session restore, analytics wiring, sticky live-order bar, clean customer footer (no version badge).
- `src/components/AdminFoundersDashboard.tsx` & `src/components/AdminCustomerInsightsPanel.tsx` — Admin dashboard, real Customer Insights, required restaurant alert email on creation, App Version & manual update check in Settings.
- `src/components/MerchantWorkspace.tsx` & `src/components/MerchantAuthModal.tsx` — Restaurant portal (auto-prompts browser notification permission right after login + auto-subscribes Web Push, persistent Notification Warning banner, Live Orders, Menu, Reports, Settings/Delivery/Change PIN).
- `src/components/Header.tsx`, `PaymentModal.tsx`, `DigitalReceiptModal.tsx`, `ActiveOrdersModal.tsx`, `ItemDetailModal.tsx`, `CustomerAuthModal.tsx`, `MapLocationPicker.tsx`, `LegalModal.tsx`, `AnalyticsConsentBanner.tsx`.
- `src/firebase/config.ts`, `src/firebase/db.ts`, `src/firebase/authHeaders.ts` — Firebase client setup (IndexedDB/localStorage persistence), Firestore helpers, merchant portal token storage.
- `public/sw.js` & `src/pwa/registerPwaUpdates.ts` — Service worker (never caches `/api/*` or auth requests), auto-update checks every launch + every 30 minutes + manual check in Admin Settings.
- `firestore.rules` & `firebase-blueprint.json` — Deployed Firestore security rules and schema blueprint.

---

## 3. Environment Variables (Render)

> **NEVER commit real secrets to Git.** Configure these strictly in **Render Dashboard → Service → Environment**.

### Required in Production
| Variable | Purpose |
|---|---|
| `NODE_ENV` | Set to `production`. |
| `APP_BASE_URL` | Public URL, e.g. `https://flaster.ae`. |
| `PORTAL_SESSION_SECRET` | Long random secret (32+ bytes) used to sign restaurant/admin portal session tokens. Server logs a loud warning if missing in production. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Full Firebase Admin SDK service account JSON (or `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`) so the server can read/write Firestore and verify Firebase ID tokens. |
| `RESEND_API_KEY` | Resend API key for sending email verification codes, restaurant fallback order alerts, and admin error alerts. |
| `EMAIL_FROM` | Verified sender address, e.g. `Flaster <orders@flaster.ae>` (`RESEND_FROM_EMAIL` is also accepted as a fallback if set). |
| `VAPID_PUBLIC_KEY` | Web Push VAPID public key. |
| `VAPID_PRIVATE_KEY` | Web Push VAPID private key (server only). |
| `VAPID_SUBJECT` | Contact URI for Web Push, e.g. `mailto:flaster.ae@gmail.com`. |

### Optional / Feature Flags
| Variable | Default | Purpose |
|---|---|---|
| `ONLINE_PAYMENTS_ENABLED` | `false` | Master kill switch for all online payment routes. **Keep `false`** until licensed online payment is approved. |
| `ADMIN_ALERT_EMAIL` | *(optional)* | Email address receiving rate-limited HTTP 500 server error summaries (at most 1 email per error type every 30 minutes). |
| `RESEND_DOMAIN_VERIFIED` | `true` | Optional flag (`false` disables Resend sending safely). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | *(empty)* | Optional SMTP fallback; not needed when `RESEND_API_KEY` and `EMAIL_FROM` are configured. |
| `ZIINA_*`, `STRIPE_*`, `JEEBLY_*`, `PICKUP_SECRET_PEPPER` | *(unused)* | Legacy/future integrations; completely inactive while `ONLINE_PAYMENTS_ENABLED=false` and delivery dispatch is disabled. |

---

## 4. Firebase Architecture, Privacy & Security Rules

- **Firebase Project:** `ai-studio-barakahbitesuaes-cceba63d-44f9-41e2-9a10-0a01f193ce19`
- **Admin Allowlist (identical in `src/config/platformConfig.ts`, `src/server/adminAuth.ts`, and `firestore.rules`):**
  1. `aisha666668887777@gmail.com`
  2. `flaster.ae@gmail.com`
  *(Both require `email_verified === true` on the Firebase Auth token.)*

### Key Firestore Collections
| Collection | Access Policy (`firestore.rules`) |
|---|---|
| `/merchants/{merchantId}` | **Public storefront ONLY** (name, category, neighborhood, map coordinates, open status, optional delivery fee/min order, card-at-restaurant flag). Zero private contact or banking fields. |
| `/merchants_private/{merchantId}` | **Admin or owning Merchant ONLY** (IBAN, phone, notificationEmail, username, commissionPercent, totalSales, push counts). |
| `/users/{userId}` | **Owner or Admin ONLY** (customer name, email, phone, loyalty points, order count). |
| `/wallets/{userId}`, `/loyalty_transactions/{id}`, `/social_follow_claims/{id}` | **Owner or Admin** with bounded rules preventing self-minting points. |
| `/orders/{orderId}` | **Customer (own), Owning Merchant, or Admin.** Customer can only cancel while `placed`. |
| `/surplus_items/{itemId}` | Public read; write strictly by Admin or owning Merchant. |
| `/transaction_ledger/{orderId}` & `/monthly_invoices/{id}` | Admin full CRUD; owning Merchant read-only (status updates on non-terminal orders). |
| `/analytics_daily/{YYYY-MM-DD}` & subcollections | **Server-written ONLY; Admin read-only.** Contains daily aggregated counts and salted daily visitor hashes — **zero emails, zero phone numbers, zero browser fingerprinting**. |
| `/admin_audit_logs/{id}`, `/order_notification_logs/{id}`, `/commission_logs/{id}` | **Server-written ONLY; Admin read-only.** |
| `/merchant_credentials/{id}`, `/merchant_login_attempts/{id}`, `/email_verifications/{id}`, `/phone_verifications/{id}`, `/idempotency_keys/{id}` | **Strictly Server-Only** (`allow read, write: if false`). |

### Updating Security Rules
After editing `firestore.rules`, deploy via Firebase CLI (`firebase deploy --only firestore:rules`) or AI Studio's Firebase deploy tool.

---

## 5. Deployment on Render & PWA Auto-Update

### Render Deployment
1. Push commits to the connected GitHub branch.
2. Render runs `npm install && npm run build` and starts the server with `npm start` (`tsx server.ts` / `node server.ts` per `package.json`).
3. Verify `GET https://flaster.ae/api/version` returns `{"version":"1.5.0", ...}`.

### PWA Update Flow (`v1.5.0`)
- `public/sw.js` skips caching all `/api/*`, Firebase Auth, and authenticated requests (`network-only`).
- `src/pwa/registerPwaUpdates.ts` checks `/api/version` and triggers `registration.update()` on every app open, when returning from background (`visibilitychange`), and every **30 minutes** while open.
- When a new build is detected, a top bilingual banner prompts the user to tap **Update Now** (`skipWaiting` + reload).
- The version number (`v1.5.0`) and **Check for updates** button are shown strictly inside **Admin → Settings** (hidden from the customer footer).

---

## 6. Local Development & End-to-End Test Checklist

### Run Locally
```bash
npm install
npm run dev      # Starts Express + Vite on http://localhost:3000
npm run lint     # TypeScript type-check (tsc --noEmit)
npm run build    # Production bundle build
```

### Pre-Release Verification Checklist
1. **No VAT / Clean Customer Footer:** Verify zero VAT/TRN text appears in Checkout, Digital Receipt, Admin Settings, Monthly Reports, or CSV exports. Verify the customer footer has no version number and that `v1.5.0` + **Check for updates** appears in **Admin → Settings**.
2. **Customer Auth & Account Switching:** Sign in with Google Account A → Sign out → Tap Google Sign-In again → Confirm Google Account Chooser opens and signing into Account B shows zero data from Account A. Close and reopen tab → Confirm customer stays signed in and is NOT re-asked for phone number.
3. **Add Restaurant Required Email:** In **Admin → Merchants → Add Restaurant**, try submitting without a Restaurant Alert Email → Confirm submission is blocked until a valid email is entered (both client and server).
4. **Restaurant 90-Day Login & Auto Notification Prompt:** Sign into Merchant Portal with username + 6-digit PIN ("Stay signed in" checked) → Confirm the browser automatically prompts for notification permission right after login (and the top **Notifications OFF** banner stays visible if dismissed/blocked) → Reload page → Confirm portal stays logged in without re-entering PIN → Send a test alert and confirm delivery via Web Push or `EMAIL_FROM` via Resend.
5. **Order Lifecycle (Pickup & Optional Delivery):** Enable restaurant-own delivery in Merchant Settings → Place an order as Customer → Verify restaurant receives alert and sees order immediately in Live Orders → Verify commission is calculated on food subtotal only → Advance status (`Placed` → `Accepted` → `Preparing` → `Out for delivery` / `Ready` → `Completed`) → Confirm customer sees live updates in sticky bar and **My Orders**.
6. **Admin Dashboard:** Sign in as allowlisted admin → Verify **Customer Insights** loads real counts, **Users** tab loads real Firestore `/users` and persists point adjustments, **Merchants** tab shows **Notifications OFF** warning badges and uses the interactive map picker, and **Settings** persists Regions, Categories, and Commission/Loyalty settings.
7. **Disabled Routes Safety:** Confirm `POST /api/payments/create-checkout` and `POST /api/delivery/dispatch` return HTTP `410` and send zero admin alert emails.

---

## 7. Known Limitations & Future To-Dos

- **Online Payments (Deferred):** Kept disabled (`ONLINE_PAYMENTS_ENABLED=false`) until UAE payment gateway licensing/merchant onboarding is finalized. Restaurants may accept card via their own physical POS machine at pickup/delivery; do not embed third-party restaurant payment links inside Flaster.
- **iOS Web Push Requirement:** On iPhone/iPad, Safari only delivers Web Push notifications after the restaurant taps **Share → Add to Home Screen** and opens the installed app. The Merchant Portal banner guides staff through this and reminds them to keep Live Orders open during service hours as a backup.
- **In-Memory Fallback vs Firestore:** Locally without `FIREBASE_SERVICE_ACCOUNT_JSON`, some server modules fall back to in-memory storage; in production on Render, ensure `FIREBASE_SERVICE_ACCOUNT_JSON` is always set so all analytics, lockouts, credentials, orders, and invoices persist across restarts.

---

## 8. Third-Party Services & Account Ownership

Ensure the founders hold primary owner credentials (2FA enabled) for all external services:
- **GitHub:** Source code repository.
- **Render:** Web service hosting, custom domain (`flaster.ae`), SSL, and environment variables (`RESEND_API_KEY`, `EMAIL_FROM`, `VAPID_*`, `PORTAL_SESSION_SECRET`, `FIREBASE_SERVICE_ACCOUNT_JSON`).
- **Firebase / Google Cloud:** Project `ai-studio-barakahbitesuaes-cceba63d-44f9-41e2-9a10-0a01f193ce19` (Firestore, Authentication, Service Account keys).
- **Domain Registrar / DNS:** `flaster.ae` DNS records (Render CNAME/A records + Resend SPF/DKIM/DMARC records).
- **Resend:** Transactional email delivery for `flaster.ae` (`EMAIL_FROM` + `RESEND_API_KEY`).
- **Google Analytics 4:** Property `G-J38SD2XS3F`.
- **OpenStreetMap / Leaflet:** Free public map tiles (no API key required; keep Leaflet attribution visible).
- **VAPID Keys:** Self-generated Web Push keypair stored in Render environment variables.
