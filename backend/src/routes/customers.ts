import { Router } from "express";
import { body, param, query, validationResult } from "express-validator";
import { pool } from "../db/pool";
import { requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// All customer routes require login. Admin + Sales can create/edit;
// everyone authenticated can view/search (warehouse/accounts often need to look up a customer).
router.use(requireAuth);

const CUSTOMER_TYPES = ["Retail", "Wholesale", "Distributor"];
const CUSTOMER_STATUSES = ["Lead", "Active", "Inactive"];

function handleValidation(req: any, res: any): boolean {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ error: "Validation failed", details: errors.array() });
    return true;
  }
  return false;
}

// GET /customers?search=&status=&type=&page=&pageSize=
router.get(
  "/",
  [
    query("page").optional().isInt({ min: 1 }),
    query("pageSize").optional().isInt({ min: 1, max: 100 }),
  ],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const { search, status, type } = req.query;
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.pageSize as string) || 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: any[] = [];

    if (search) {
      values.push(`%${search}%`);
      conditions.push(
        `(name ILIKE $${values.length} OR mobile ILIKE $${values.length} OR business_name ILIKE $${values.length} OR email ILIKE $${values.length})`
      );
    }
    if (status) {
      values.push(status);
      conditions.push(`status = $${values.length}`);
    }
    if (type) {
      values.push(type);
      conditions.push(`customer_type = $${values.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    try {
      const countResult = await pool.query(`SELECT COUNT(*) FROM customers ${whereClause}`, values);
      const total = parseInt(countResult.rows[0].count, 10);

      values.push(pageSize, offset);
      const dataResult = await pool.query(
        `SELECT * FROM customers ${whereClause} ORDER BY created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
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

// GET /customers/:id - detail page, includes follow-up notes history
router.get("/:id", [param("id").isInt()], async (req: any, res: any) => {
  if (handleValidation(req, res)) return;

  try {
    const customerResult = await pool.query("SELECT * FROM customers WHERE id = $1", [req.params.id]);
    if (!customerResult.rows[0]) {
      return res.status(404).json({ error: "Customer not found" });
    }

    const followupsResult = await pool.query(
      `SELECT f.*, u.name AS created_by_name FROM customer_followups f
       LEFT JOIN users u ON u.id = f.created_by
       WHERE f.customer_id = $1 ORDER BY f.created_at DESC`,
      [req.params.id]
    );

    res.json({ customer: customerResult.rows[0], followups: followupsResult.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /customers - create (Admin, Sales)
router.post(
  "/",
  requireRole("Admin", "Sales"),
  [
    body("name").notEmpty().withMessage("Customer name is required"),
    body("mobile").notEmpty().withMessage("Mobile number is required"),
    body("email").optional({ checkFalsy: true }).isEmail(),
    body("customer_type").isIn(CUSTOMER_TYPES).withMessage(`customer_type must be one of ${CUSTOMER_TYPES.join(", ")}`),
    body("status").optional().isIn(CUSTOMER_STATUSES),
  ],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const {
      name, mobile, email, business_name, gst_number,
      customer_type, address, status, follow_up_date, notes,
    } = req.body;

    try {
      const result = await pool.query(
        `INSERT INTO customers
          (name, mobile, email, business_name, gst_number, customer_type, address, status, follow_up_date, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [name, mobile, email || null, business_name || null, gst_number || null,
         customer_type, address || null, status || "Lead", follow_up_date || null,
         notes || null, req.user.id]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PUT /customers/:id - edit (Admin, Sales)
router.put(
  "/:id",
  requireRole("Admin", "Sales"),
  [
    param("id").isInt(),
    body("customer_type").optional().isIn(CUSTOMER_TYPES),
    body("status").optional().isIn(CUSTOMER_STATUSES),
    body("email").optional({ checkFalsy: true }).isEmail(),
  ],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const fields = [
      "name", "mobile", "email", "business_name", "gst_number",
      "customer_type", "address", "status", "follow_up_date", "notes",
    ];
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

    updates.push(`updated_at = now()`);
    values.push(req.params.id);

    try {
      const result = await pool.query(
        `UPDATE customers SET ${updates.join(", ")} WHERE id = $${values.length} RETURNING *`,
        values
      );
      if (!result.rows[0]) {
        return res.status(404).json({ error: "Customer not found" });
      }
      res.json(result.rows[0]);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// POST /customers/:id/followups - add a follow-up note (Admin, Sales)
router.post(
  "/:id/followups",
  requireRole("Admin", "Sales"),
  [param("id").isInt(), body("note").notEmpty().withMessage("Note text is required")],
  async (req: any, res: any) => {
    if (handleValidation(req, res)) return;

    const { note, follow_up_date } = req.body;

    try {
      const customerCheck = await pool.query("SELECT id FROM customers WHERE id = $1", [req.params.id]);
      if (!customerCheck.rows[0]) {
        return res.status(404).json({ error: "Customer not found" });
      }

      const result = await pool.query(
        `INSERT INTO customer_followups (customer_id, note, follow_up_date, created_by)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [req.params.id, note, follow_up_date || null, req.user.id]
      );

      // Keep the customer's headline follow_up_date in sync if a new date is provided.
      if (follow_up_date) {
        await pool.query("UPDATE customers SET follow_up_date = $1, updated_at = now() WHERE id = $2", [
          follow_up_date,
          req.params.id,
        ]);
      }

      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

export default router;
