import bcrypt from "bcryptjs";
import { pool } from "./pool";

const DEMO_PASSWORD = "Password@123";

async function seed() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const users = [
    { name: "Admin User", email: "admin@demo.com", role: "Admin" },
    { name: "Sales User", email: "sales@demo.com", role: "Sales" },
    { name: "Warehouse User", email: "warehouse@demo.com", role: "Warehouse" },
    { name: "Accounts User", email: "accounts@demo.com", role: "Accounts" },
  ];

  console.log("Seeding demo users (password for all: Password@123)...");
  for (const u of users) {
    await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING`,
      [u.name, u.email, passwordHash, u.role]
    );
  }

  console.log("Seeding sample products...");
  const products = [
    { name: "Steel Bolt 10mm", sku: "SKU-BOLT-10", category: "Hardware", price: 5.5, stock: 500, min: 50, location: "Warehouse A" },
    { name: "Steel Bolt 12mm", sku: "SKU-BOLT-12", category: "Hardware", price: 6.75, stock: 300, min: 50, location: "Warehouse A" },
    { name: "PVC Pipe 1inch", sku: "SKU-PIPE-1", category: "Plumbing", price: 120, stock: 80, min: 20, location: "Warehouse B" },
    { name: "Cement Bag 50kg", sku: "SKU-CEM-50", category: "Construction", price: 380, stock: 40, min: 10, location: "Warehouse B" },
  ];
  for (const p of products) {
    await pool.query(
      `INSERT INTO products (name, sku, category, unit_price, current_stock, min_stock_alert, location)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (sku) DO NOTHING`,
      [p.name, p.sku, p.category, p.price, p.stock, p.min, p.location]
    );
  }

  console.log("Seeding sample customer...");
  await pool.query(
    `INSERT INTO customers (name, mobile, email, business_name, gst_number, customer_type, address, status, follow_up_date, notes)
     SELECT 'Ramesh Traders', '9800000000', 'ramesh@traders.com', 'Ramesh Traders Pvt Ltd', '29ABCDE1234F2Z5',
            'Wholesale', 'Kathmandu, Nepal', 'Active', CURRENT_DATE + INTERVAL '7 days', 'Prefers phone follow-up'
     WHERE NOT EXISTS (SELECT 1 FROM customers WHERE mobile = '9800000000')`
  );

  console.log("Seed complete.");
  console.log("Demo logins (all use password: Password@123):");
  users.forEach((u) => console.log(`  ${u.role.padEnd(10)} -> ${u.email}`));

  await pool.end();
}

seed().catch((err) => {
  console.error("Seeding failed:", err);
  process.exit(1);
});
