import { Router } from "express";
import { body, param, query, validationResult } from "express-validator";
import { pool } from "../db/pool";
import { requireAuth, requireRole } from "../middleware/auth";

const router = Router();
router.use(requireAuth);

function handleValidation(req: any, res: any): boolean {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ error: "Validation failed", details: errors.array() });
    return true;
  }
  return false;
}

// GET /products?search=&category=&lowStock=true&page=&pageSize=
router.get(
  "/",
  [query("page").optional().isInt({ min: 1 }), query("pageSize").optional().isInt({ min: 1, max: 100 })],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const { search, category, lowStock } = req.query;
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.pageSize as string) || 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: any[] = [];

    if (search) {
      values.push(`%${search}%`);
      conditions.push(`(name ILIKE $${values.length} OR sku ILIKE $${values.length})`);
    }
    if (category) {
      values.push(category);
      conditions.push(`category = $${values.length}`);
    }
    if (lowStock === "true") {
      conditions.push(`current_stock <= min_stock_alert`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    try {
      const countResult = await pool.query(`SELECT COUNT(*) FROM products ${whereClause}`, values);
      const total = parseInt(countResult.rows[0].count, 10);

      values.push(pageSize, offset);
      const dataResult = await pool.query(
        `SELECT * FROM products ${whereClause} ORDER BY name ASC LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values
      );

      res.json({
        data: dataResult.rows,
        pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// GET /products/:id
router.get("/:id", [param("id").isInt()], async (req: any, res: any) => {
  if (handleValidation(req, res)) return;
  try {
    const result = await pool.query("SELECT * FROM products WHERE id = $1", [req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: "Product not found" });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /products/:id/movements - stock movement log for a product
router.get("/:id/movements", [param("id").isInt()], async (req: any, res: any) => {
  if (handleValidation(req, res)) return;
  try {
    const result = await pool.query(
      `SELECT m.*, u.name AS created_by_name FROM stock_movements m
       LEFT JOIN users u ON u.id = m.created_by
       WHERE m.product_id = $1 ORDER BY m.created_at DESC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /products - create (Admin, Warehouse)
router.post(
  "/",
  requireRole("Admin", "Warehouse"),
  [
    body("name").notEmpty().withMessage("Product name is required"),
    body("sku").notEmpty().withMessage("SKU is required"),
    body("unit_price").isFloat({ min: 0 }).withMessage("unit_price must be a non-negative number"),
    body("current_stock").optional().isInt({ min: 0 }),
    body("min_stock_alert").optional().isInt({ min: 0 }),
  ],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const { name, sku, category, unit_price, current_stock, min_stock_alert, location } = req.body;

    try {
      const existing = await pool.query("SELECT id FROM products WHERE sku = $1", [sku]);
      if (existing.rows[0]) {
        return res.status(409).json({ error: "A product with this SKU already exists" });
      }

      const result = await pool.query(
        `INSERT INTO products (name, sku, category, unit_price, current_stock, min_stock_alert, location)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [name, sku, category || null, unit_price, current_stock || 0, min_stock_alert || 0, location || null]
      );

      const product = result.rows[0];

      // If created with an initial stock count, log it as an IN movement for traceability.
      if (product.current_stock > 0) {
        await pool.query(
          `INSERT INTO stock_movements (product_id, quantity_changed, movement_type, reason, reference_type, created_by)
           VALUES ($1, $2, 'IN', 'Initial stock on product creation', 'MANUAL', $3)`,
          [product.id, product.current_stock, req.user.id]
        );
      }

      res.status(201).json(product);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PUT /products/:id - edit product details (Admin, Warehouse)
// NOTE: this does not directly change current_stock; use /stock-movements for that,
// so every stock change is always logged.
router.put(
  "/:id",
  requireRole("Admin", "Warehouse"),
  [param("id").isInt(), body("unit_price").optional().isFloat({ min: 0 })],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const fields = ["name", "sku", "category", "unit_price", "min_stock_alert", "location"];
    const updates: string[] = [];
    const values: any[] = [];

    for (const field of fields) {
      if (req.body[field] !== undefined) {
        values.push(req.body[field]);
        updates.push(`${field} = $${values.length}`);
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: "No fields provided to update" });
    }

    updates.push("updated_at = now()");
    values.push(req.params.id);

    try {
      const result = await pool.query(
        `UPDATE products SET ${updates.join(", ")} WHERE id = $${values.length} RETURNING *`,
        values
      );
      if (!result.rows[0]) return res.status(404).json({ error: "Product not found" });
      res.json(result.rows[0]);
    } catch (err: any) {
      if (err.code === "23505") {
        return res.status(409).json({ error: "A product with this SKU already exists" });
      }
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// POST /products/:id/stock-movements - manually adjust stock (Admin, Warehouse)
// This is the ONLY path (besides challan confirmation) that changes current_stock,
// so every unit in/out is always traceable in stock_movements.
router.post(
  "/:id/stock-movements",
  requireRole("Admin", "Warehouse"),
  [
    param("id").isInt(),
    body("quantity").isInt({ gt: 0 }).withMessage("quantity must be a positive integer"),
    body("movement_type").isIn(["IN", "OUT"]).withMessage("movement_type must be IN or OUT"),
    body("reason").notEmpty().withMessage("reason is required"),
  ],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const { quantity, movement_type, reason } = req.body;
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const productResult = await client.query("SELECT * FROM products WHERE id = $1 FOR UPDATE", [req.params.id]);
      const product = productResult.rows[0];
      if (!product) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Product not found" });
      }

      const delta = movement_type === "IN" ? quantity : -quantity;
      const newStock = product.current_stock + delta;

      if (newStock < 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: `Insufficient stock. Current stock is ${product.current_stock}, cannot remove ${quantity}.`,
        });
      }

      await client.query("UPDATE products SET current_stock = $1, updated_at = now() WHERE id = $2", [
        newStock,
        product.id,
      ]);

      const movementResult = await client.query(
        `INSERT INTO stock_movements (product_id, quantity_changed, movement_type, reason, reference_type, created_by)
         VALUES ($1,$2,$3,$4,'MANUAL',$5) RETURNING *`,
        [product.id, quantity, movement_type, reason, req.user.id]
      );

      await client.query("COMMIT");
      res.status(201).json({ movement: movementResult.rows[0], newStock });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    } finally {
      client.release();
    }
  }
);

export default router;
