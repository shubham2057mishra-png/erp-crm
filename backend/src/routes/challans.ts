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

async function generateChallanNumber(client: any): Promise<string> {
  const result = await client.query("SELECT nextval('challan_number_seq') AS seq");
  const seq = result.rows[0].seq;
  return `CH-${String(seq).padStart(6, "0")}`;
}

// GET /challans?status=&customer_id=&page=&pageSize=
router.get(
  "/",
  [query("page").optional().isInt({ min: 1 }), query("pageSize").optional().isInt({ min: 1, max: 100 })],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const { status, customer_id } = req.query;
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.pageSize as string) || 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: any[] = [];

    if (status) {
      values.push(status);
      conditions.push(`c.status = $${values.length}`);
    }
    if (customer_id) {
      values.push(customer_id);
      conditions.push(`c.customer_id = $${values.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    try {
      const countResult = await pool.query(`SELECT COUNT(*) FROM challans c ${whereClause}`, values);
      const total = parseInt(countResult.rows[0].count, 10);

      values.push(pageSize, offset);
      const dataResult = await pool.query(
        `SELECT c.*, cu.name AS customer_name, u.name AS created_by_name
         FROM challans c
         JOIN customers cu ON cu.id = c.customer_id
         LEFT JOIN users u ON u.id = c.created_by
         ${whereClause}
         ORDER BY c.created_at DESC
         LIMIT $${values.length - 1} OFFSET $${values.length}`,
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

// GET /challans/:id - detail with line items
router.get("/:id", [param("id").isInt()], async (req: any, res: any) => {
  if (handleValidation(req, res)) return;

  try {
    const challanResult = await pool.query(
      `SELECT c.*, cu.name AS customer_name, cu.mobile AS customer_mobile
       FROM challans c JOIN customers cu ON cu.id = c.customer_id
       WHERE c.id = $1`,
      [req.params.id]
    );
    if (!challanResult.rows[0]) return res.status(404).json({ error: "Challan not found" });

    const itemsResult = await pool.query("SELECT * FROM challan_items WHERE challan_id = $1", [req.params.id]);

    res.json({ challan: challanResult.rows[0], items: itemsResult.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /challans - create as Draft (Admin, Sales)
// Body: { customer_id, items: [{ product_id, quantity }], status: "Draft" | "Confirmed" (optional) }
router.post(
  "/",
  requireRole("Admin", "Sales"),
  [
    body("customer_id").isInt().withMessage("customer_id is required"),
    body("items").isArray({ min: 1 }).withMessage("At least one product line item is required"),
    body("items.*.product_id").isInt().withMessage("Each item needs a valid product_id"),
    body("items.*.quantity").isInt({ gt: 0 }).withMessage("Each item needs quantity > 0"),
  ],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const { customer_id, items, status } = req.body;
    const wantsConfirm = status === "Confirmed";
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const customerCheck = await client.query("SELECT id FROM customers WHERE id = $1", [customer_id]);
      if (!customerCheck.rows[0]) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Customer not found" });
      }

      // Snapshot each product's current name/sku/price at the moment it's added to the challan.
      const productIds = items.map((i: any) => i.product_id);
      const productsResult = await client.query(
        `SELECT * FROM products WHERE id = ANY($1::int[]) FOR UPDATE`,
        [productIds]
      );
      const productsById = new Map(productsResult.rows.map((p: any) => [p.id, p]));

      for (const item of items) {
        if (!productsById.has(item.product_id)) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: `Product ${item.product_id} not found` });
        }
      }

      // If the caller wants to go straight to Confirmed, validate stock BEFORE writing anything.
      if (wantsConfirm) {
        for (const item of items) {
          const product = productsById.get(item.product_id) as any;
          if (product.current_stock < item.quantity) {
            await client.query("ROLLBACK");
            return res.status(400).json({
              error: `Insufficient stock for ${product.name} (SKU ${product.sku}). Available: ${product.current_stock}, requested: ${item.quantity}.`,
            });
          }
        }
      }

      const challanNumber = await generateChallanNumber(client);
      const totalQuantity = items.reduce((sum: number, i: any) => sum + i.quantity, 0);

      const challanResult = await client.query(
        `INSERT INTO challans (challan_number, customer_id, status, total_quantity, created_by, confirmed_at)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [challanNumber, customer_id, wantsConfirm ? "Confirmed" : "Draft", totalQuantity, req.user.id, wantsConfirm ? new Date() : null]
      );
      const challan = challanResult.rows[0];

      for (const item of items) {
        const product = productsById.get(item.product_id) as any;
        await client.query(
          `INSERT INTO challan_items (challan_id, product_id, product_name_snapshot, product_sku_snapshot, unit_price_snapshot, quantity)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [challan.id, product.id, product.name, product.sku, product.unit_price, item.quantity]
        );

        if (wantsConfirm) {
          const newStock = product.current_stock - item.quantity;
          await client.query("UPDATE products SET current_stock = $1, updated_at = now() WHERE id = $2", [
            newStock,
            product.id,
          ]);
          await client.query(
            `INSERT INTO stock_movements (product_id, quantity_changed, movement_type, reason, reference_type, reference_id, created_by)
             VALUES ($1,$2,'OUT','Sales challan confirmed','CHALLAN',$3,$4)`,
            [product.id, item.quantity, challan.id, req.user.id]
          );
        }
      }

      await client.query("COMMIT");

      const itemsResult = await pool.query("SELECT * FROM challan_items WHERE challan_id = $1", [challan.id]);
      res.status(201).json({ challan, items: itemsResult.rows });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    } finally {
      client.release();
    }
  }
);

// PUT /challans/:id - edit a Draft challan's items (Admin, Sales). Confirmed challans are immutable.
router.put(
  "/:id",
  requireRole("Admin", "Sales"),
  [
    param("id").isInt(),
    body("items").isArray({ min: 1 }).withMessage("At least one product line item is required"),
    body("items.*.product_id").isInt(),
    body("items.*.quantity").isInt({ gt: 0 }),
  ],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const { items } = req.body;
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const challanResult = await client.query("SELECT * FROM challans WHERE id = $1 FOR UPDATE", [req.params.id]);
      const challan = challanResult.rows[0];
      if (!challan) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Challan not found" });
      }
      if (challan.status !== "Draft") {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Only Draft challans can be edited" });
      }

      const productIds = items.map((i: any) => i.product_id);
      const productsResult = await client.query("SELECT * FROM products WHERE id = ANY($1::int[])", [productIds]);
      const productsById = new Map(productsResult.rows.map((p: any) => [p.id, p]));

      for (const item of items) {
        if (!productsById.has(item.product_id)) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: `Product ${item.product_id} not found` });
        }
      }

      await client.query("DELETE FROM challan_items WHERE challan_id = $1", [challan.id]);

      const totalQuantity = items.reduce((sum: number, i: any) => sum + i.quantity, 0);
      for (const item of items) {
        const product = productsById.get(item.product_id) as any;
        await client.query(
          `INSERT INTO challan_items (challan_id, product_id, product_name_snapshot, product_sku_snapshot, unit_price_snapshot, quantity)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [challan.id, product.id, product.name, product.sku, product.unit_price, item.quantity]
        );
      }

      const updatedChallanResult = await client.query(
        "UPDATE challans SET total_quantity = $1 WHERE id = $2 RETURNING *",
        [totalQuantity, challan.id]
      );

      await client.query("COMMIT");

      const itemsResult = await pool.query("SELECT * FROM challan_items WHERE challan_id = $1", [challan.id]);
      res.json({ challan: updatedChallanResult.rows[0], items: itemsResult.rows });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    } finally {
      client.release();
    }
  }
);

// POST /challans/:id/confirm - confirm a Draft challan (Admin, Sales)
// Reduces stock for every line item. Stock must never go negative — if any
// line item has insufficient stock, the ENTIRE confirmation is rejected atomically.
router.post("/:id/confirm", requireRole("Admin", "Sales"), [param("id").isInt()], async (req: any, res: any) => {
  if (handleValidation(req, res)) return;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const challanResult = await client.query("SELECT * FROM challans WHERE id = $1 FOR UPDATE", [req.params.id]);
    const challan = challanResult.rows[0];
    if (!challan) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Challan not found" });
    }
    if (challan.status !== "Draft") {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: `Only Draft challans can be confirmed (current status: ${challan.status})` });
    }

    const itemsResult = await client.query("SELECT * FROM challan_items WHERE challan_id = $1", [challan.id]);
    const items = itemsResult.rows;

    const productIds = items.map((i: any) => i.product_id);
    const productsResult = await client.query("SELECT * FROM products WHERE id = ANY($1::int[]) FOR UPDATE", [
      productIds,
    ]);
    const productsById = new Map(productsResult.rows.map((p: any) => [p.id, p]));

    // Validate ALL items have sufficient stock before mutating anything.
    const insufficient: string[] = [];
    for (const item of items) {
      const product = productsById.get(item.product_id) as any;
      if (!product || product.current_stock < item.quantity) {
        insufficient.push(
          `${item.product_name_snapshot} (SKU ${item.product_sku_snapshot}): available ${product ? product.current_stock : 0}, requested ${item.quantity}`
        );
      }
    }

    if (insufficient.length > 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: "Insufficient stock for one or more items. Challan was not confirmed.",
        details: insufficient,
      });
    }

    for (const item of items) {
      const product = productsById.get(item.product_id) as any;
      const newStock = product.current_stock - item.quantity;
      await client.query("UPDATE products SET current_stock = $1, updated_at = now() WHERE id = $2", [
        newStock,
        product.id,
      ]);
      await client.query(
        `INSERT INTO stock_movements (product_id, quantity_changed, movement_type, reason, reference_type, reference_id, created_by)
         VALUES ($1,$2,'OUT','Sales challan confirmed','CHALLAN',$3,$4)`,
        [product.id, item.quantity, challan.id, req.user.id]
      );
    }

    const updatedChallanResult = await client.query(
      "UPDATE challans SET status = 'Confirmed', confirmed_at = now() WHERE id = $1 RETURNING *",
      [challan.id]
    );

    await client.query("COMMIT");
    res.json({ challan: updatedChallanResult.rows[0], items });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  } finally {
    client.release();
  }
});

// POST /challans/:id/cancel - cancel a challan (Admin, Sales)
// If the challan was already Confirmed, its stock deductions are reversed (restocked).
router.post("/:id/cancel", requireRole("Admin", "Sales"), [param("id").isInt()], async (req: any, res: any) => {
  if (handleValidation(req, res)) return;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const challanResult = await client.query("SELECT * FROM challans WHERE id = $1 FOR UPDATE", [req.params.id]);
    const challan = challanResult.rows[0];
    if (!challan) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Challan not found" });
    }
    if (challan.status === "Cancelled") {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Challan is already cancelled" });
    }

    if (challan.status === "Confirmed") {
      const itemsResult = await client.query("SELECT * FROM challan_items WHERE challan_id = $1", [challan.id]);
      for (const item of itemsResult.rows) {
        await client.query(
          "UPDATE products SET current_stock = current_stock + $1, updated_at = now() WHERE id = $2",
          [item.quantity, item.product_id]
        );
        await client.query(
          `INSERT INTO stock_movements (product_id, quantity_changed, movement_type, reason, reference_type, reference_id, created_by)
           VALUES ($1,$2,'IN','Challan cancelled - stock reversed','CHALLAN',$3,$4)`,
          [item.product_id, item.quantity, challan.id, req.user.id]
        );
      }
    }

    const updatedChallanResult = await client.query(
      "UPDATE challans SET status = 'Cancelled' WHERE id = $1 RETURNING *",
      [challan.id]
    );

    await client.query("COMMIT");
    res.json(updatedChallanResult.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  } finally {
    client.release();
  }
});

export default router;
