-- Mini ERP + CRM Operations Portal — PostgreSQL schema
-- Safe to run multiple times (IF NOT EXISTS everywhere).

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(150) NOT NULL,
  email         VARCHAR(150) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(20) NOT NULL CHECK (role IN ('Admin', 'Sales', 'Warehouse', 'Accounts')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customers (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(150) NOT NULL,
  mobile        VARCHAR(20) NOT NULL,
  email         VARCHAR(150),
  business_name VARCHAR(150),
  gst_number    VARCHAR(30),
  customer_type VARCHAR(20) NOT NULL CHECK (customer_type IN ('Retail', 'Wholesale', 'Distributor')),
  address       TEXT,
  status        VARCHAR(20) NOT NULL DEFAULT 'Lead' CHECK (status IN ('Lead', 'Active', 'Inactive')),
  follow_up_date DATE,
  notes         TEXT,
  created_by    INTEGER REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (name);
CREATE INDEX IF NOT EXISTS idx_customers_status ON customers (status);

-- Follow-up notes log (a customer can have many follow-up entries over time)
CREATE TABLE IF NOT EXISTS customer_followups (
  id             SERIAL PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  note           TEXT NOT NULL,
  follow_up_date DATE,
  created_by     INTEGER REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id             SERIAL PRIMARY KEY,
  name           VARCHAR(150) NOT NULL,
  sku            VARCHAR(50) UNIQUE NOT NULL,
  category       VARCHAR(100),
  unit_price     NUMERIC(12,2) NOT NULL DEFAULT 0,
  current_stock  INTEGER NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
  min_stock_alert INTEGER NOT NULL DEFAULT 0,
  location       VARCHAR(100),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_sku ON products (sku);
CREATE INDEX IF NOT EXISTS idx_products_name ON products (name);

CREATE TABLE IF NOT EXISTS stock_movements (
  id               SERIAL PRIMARY KEY,
  product_id       INTEGER NOT NULL REFERENCES products(id),
  quantity_changed INTEGER NOT NULL,
  movement_type    VARCHAR(3) NOT NULL CHECK (movement_type IN ('IN', 'OUT')),
  reason           VARCHAR(255) NOT NULL,
  reference_type   VARCHAR(30),        -- e.g. 'CHALLAN', 'MANUAL'
  reference_id     INTEGER,            -- e.g. challan id, nullable
  created_by       INTEGER REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements (product_id);

CREATE TABLE IF NOT EXISTS challans (
  id              SERIAL PRIMARY KEY,
  challan_number  VARCHAR(30) UNIQUE NOT NULL,
  customer_id     INTEGER NOT NULL REFERENCES customers(id),
  status          VARCHAR(20) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Confirmed', 'Cancelled')),
  total_quantity  INTEGER NOT NULL DEFAULT 0,
  created_by      INTEGER REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_challans_customer ON challans (customer_id);
CREATE INDEX IF NOT EXISTS idx_challans_status ON challans (status);

-- Line items store a PRODUCT SNAPSHOT (name/sku/price at time of adding),
-- not just a product_id, per the spec — so historical challans stay accurate
-- even if the product is later renamed or repriced.
CREATE TABLE IF NOT EXISTS challan_items (
  id                    SERIAL PRIMARY KEY,
  challan_id            INTEGER NOT NULL REFERENCES challans(id) ON DELETE CASCADE,
  product_id            INTEGER NOT NULL REFERENCES products(id),
  product_name_snapshot VARCHAR(150) NOT NULL,
  product_sku_snapshot  VARCHAR(50) NOT NULL,
  unit_price_snapshot   NUMERIC(12,2) NOT NULL,
  quantity              INTEGER NOT NULL CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS idx_challan_items_challan ON challan_items (challan_id);

-- Sequence-backed helper for human-readable challan numbers (CH-000001 etc.)
CREATE SEQUENCE IF NOT EXISTS challan_number_seq START 1;
