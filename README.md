# Mini ERP + CRM Operations Portal

A small internal ERP/CRM system for a wholesale/distribution company covering customer CRM,
product & inventory management, and sales challans with stock-safe business logic.

**Stack:** Node.js + TypeScript + Express + PostgreSQL (backend) · React + TypeScript + Vite (frontend)

---

## 1. Architecture Overview

```
erp-crm/
├── backend/            Express + TypeScript REST API
│   ├── src/
│   │   ├── db/         pool.ts (pg connection), schema.sql, migrate.ts, seed.ts
│   │   ├── middleware/ auth.ts (JWT verify + role guard)
│   │   ├── routes/     auth.ts, customers.ts, products.ts, challans.ts
│   │   └── index.ts    app bootstrap
│   └── Dockerfile
├── frontend/           React + TypeScript admin UI (Vite)
│   ├── src/
│   │   ├── api/        client.ts (fetch wrapper), AuthContext.tsx
│   │   └── pages/       Login, Dashboard, Customers, CustomerDetail, Products, Challans, ChallanDetail
│   └── Dockerfile
├── docs/
│   └── postman_collection.json
├── docker-compose.yml   (bonus: run db + backend + frontend together)
└── .github/workflows/ci.yml  (bonus: build check on push/PR)
```

**Request flow:** React SPA → REST API (JWT bearer auth) → PostgreSQL. Every route in the
backend goes through `requireAuth` (valid JWT) and, for mutating endpoints, `requireRole(...)`
to restrict which of the four roles (Admin, Sales, Warehouse, Accounts) may perform that action.

**Data design choices worth calling out:**
- `challan_items` stores a **snapshot** of product name/SKU/unit price at the time the line was
  added (not just a `product_id` foreign key), so a historical challan stays accurate even if a
  product is later renamed or repriced — as required by the spec.
- Stock is **never edited directly**. It only changes through two paths, both logged to
  `stock_movements`: (1) a manual adjustment (`POST /products/:id/stock-movements`), or
  (2) confirming/cancelling a challan. This keeps a full audit trail of every unit in/out.
- Stock changes and challan status changes run inside a single DB transaction with
  `SELECT ... FOR UPDATE` row locks, so two concurrent confirmations can't both succeed and push
  stock negative. If any line item in a challan has insufficient stock, the **entire confirm is
  rejected** — nothing is partially applied.
- `current_stock` has a `CHECK (current_stock >= 0)` constraint at the database level as a last
  line of defense in addition to the application-level check.

---

## 2. Roles & Permissions

| Action                          | Admin | Sales | Warehouse | Accounts |
|----------------------------------|:---:|:---:|:---:|:---:|
| View customers / products / challans | ✅ | ✅ | ✅ | ✅ |
| Create/edit customers, add follow-ups | ✅ | ✅ | ❌ | ❌ |
| Create/edit products, adjust stock    | ✅ | ❌ | ✅ | ❌ |
| Create/confirm/cancel challans         | ✅ | ✅ | ❌ | ❌ |

Accounts currently has read-only access across the system (useful for invoicing/reconciliation
lookups); this can be extended once an invoicing module is added — see Limitations.

---

## 3. Local Setup

### Prerequisites
- Node.js 20+
- A PostgreSQL database (local install, or a free hosted instance — see §5)

### Backend

```bash
cd backend
cp .env.example .env        # then edit DATABASE_URL, JWT_SECRET, CORS_ORIGIN
npm install
npm run migrate             # creates all tables (idempotent, safe to re-run)
npm run seed                # creates demo users + sample products/customer
npm run dev                 # starts API on http://localhost:4000
```

### Frontend

```bash
cd frontend
cp .env.example .env        # set VITE_API_URL to your backend URL
npm install
npm run dev                 # starts UI on http://localhost:5173
```

### Demo Logins (created by `npm run seed`)

All use password: **`Password@123`**

| Role       | Email               |
|------------|----------------------|
| Admin      | admin@demo.com       |
| Sales      | sales@demo.com       |
| Warehouse  | warehouse@demo.com   |
| Accounts   | accounts@demo.com    |

### Optional: run everything with Docker Compose (bonus)

```bash
docker compose up --build
# then, once containers are up, run migration + seed once against the containerized db:
docker compose exec backend node dist/db/migrate.js
docker compose exec backend node dist/db/seed.js
```
This starts Postgres, the backend on `:4000`, and the frontend on `:5173`.

---

## 4. Environment Variables

**backend/.env**
| Variable        | Description                                              |
|-----------------|-----------------------------------------------------------|
| `PORT`          | Port the API listens on (default 4000)                   |
| `DATABASE_URL`  | Full Postgres connection string                          |
| `JWT_SECRET`    | Secret used to sign JWTs — set a long random value        |
| `JWT_EXPIRES_IN`| Token lifetime, e.g. `8h`                                  |
| `CORS_ORIGIN`   | Comma-separated list of allowed frontend origins          |

**frontend/.env**
| Variable        | Description                          |
|-----------------|----------------------------------------|
| `VITE_API_URL`  | Base URL of the deployed/local backend |

Both `.env` files are gitignored; only `.env.example` is committed.

---

## 5. Deployment (free-tier hosting)

AWS is treated as a bonus per the spec; the recommended free path is:

1. **Database** — create a free Postgres instance on **Neon**, **Supabase**, or **Render Postgres**.
   Copy its connection string into `DATABASE_URL`.
2. **Backend** — deploy `backend/` to **Render** or **Railway** as a Node web service.
   - Build command: `npm install && npm run build`
   - Start command: `npm start`
   - Set the same env vars as `.env.example` in the host's dashboard.
   - After first deploy, run `npm run migrate` and `npm run seed` once (Render/Railway both offer
     a one-off "shell" or "job" command for this).
3. **Frontend** — deploy `frontend/` to **Vercel** or **Netlify**.
   - Build command: `npm run build`, output directory: `dist`
   - Set `VITE_API_URL` to the deployed backend URL.
4. Update the backend's `CORS_ORIGIN` to the deployed frontend URL once you have it.

### If you don't deploy
Run everything locally per §3, and instead provide:
- A screen recording walking through login (each role), customer CRUD, product/stock adjustment,
  and the full challan draft → confirm → stock-reduced flow (including a deliberately-triggered
  insufficient-stock rejection).
- The Postman collection at `docs/postman_collection.json` (import it, set `base_url` to
  `http://localhost:4000`, run "Login" first to auto-populate the `token` variable, then run any
  other request).

---

## 6. API Reference (selected)

All endpoints except `/auth/login` and `/health` require `Authorization: Bearer <token>`.

```
POST   /auth/login
GET    /auth/me

GET    /customers?search=&status=&type=&page=&pageSize=
GET    /customers/:id
POST   /customers
PUT    /customers/:id
POST   /customers/:id/followups

GET    /products?search=&category=&lowStock=&page=&pageSize=
GET    /products/:id
GET    /products/:id/movements
POST   /products
PUT    /products/:id
POST   /products/:id/stock-movements

GET    /challans?status=&customer_id=&page=&pageSize=
GET    /challans/:id
POST   /challans                 (create as Draft, or pass status:"Confirmed" to go straight through)
PUT    /challans/:id             (edit line items — Draft only)
POST   /challans/:id/confirm     (reduces stock; rejects atomically if any line is short)
POST   /challans/:id/cancel      (restores stock if the challan was Confirmed)
```

The full request/response set with example bodies is in `docs/postman_collection.json`.

---

## 7. Assumptions Made

- "Roles" are implemented as a single `role` column per user (one role per user), which matches
  a small internal team; the spec didn't ask for multi-role users.
- Accounts role is read-only for now since no invoicing/payments module was in scope for this
  assignment — see Limitations.
- Follow-up notes are stored as a full history (`customer_followups` table) rather than a single
  overwritten field, since "add follow-up notes" implied an ongoing log, and the customer's
  headline `follow_up_date` is kept in sync with the latest note that specifies one.
- Challan numbers are generated from a DB sequence formatted as `CH-000001` — simple, unique,
  and safe under concurrent creation.
- "Confirmed" challans are treated as immutable (no editing line items) since changing a
  confirmed sale after stock has moved would require reversal logic identical to cancellation;
  cancelling and re-creating a fresh challan is used as the correction path instead.

## 8. Known Limitations / Incomplete Parts

- No invoice generation yet (PDF export from a challan is listed as a bonus item and wasn't
  built in the time available).
- No product image upload (S3) — listed as bonus.
- No automated test suite (unit/integration tests) — given the 48-hour scope, testing was done
  manually via the Postman collection and the UI flows.
- Password reset / "forgot password" flow is out of scope; user creation is currently seed-only
  (an Admin-only "create user" screen would be a natural next addition).
- No email/SMS notifications for low-stock alerts or follow-up reminders — the dashboard
  surfaces low-stock count and Draft challan count, but doesn't push notifications yet.
- Pagination is offset-based (`page`/`pageSize`), which is simple and sufficient at this scale;
  a growing dataset would benefit from cursor-based pagination later.
