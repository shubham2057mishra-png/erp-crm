import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import { useAuth } from "../api/AuthContext";

export default function Challans() {
  const { user } = useAuth();
  const canCreate = user?.role === "Admin" || user?.role === "Sales";

  const [challans, setChallans] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [lines, setLines] = useState([{ product_id: "", quantity: "1" }]);
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      const data = await apiRequest(`/challans?${params.toString()}`);
      setChallans(data.data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function openForm() {
    setShowForm(true);
    try {
      const [cData, pData] = await Promise.all([
        apiRequest("/customers?pageSize=100"),
        apiRequest("/products?pageSize=100"),
      ]);
      setCustomers(cData.data);
      setProducts(pData.data);
    } catch (err: any) {
      setError(err.message);
    }
  }

  function addLine() {
    setLines([...lines, { product_id: "", quantity: "1" }]);
  }

  function removeLine(idx: number) {
    setLines(lines.filter((_, i) => i !== idx));
  }

  function updateLine(idx: number, field: "product_id" | "quantity", value: string) {
    const next = [...lines];
    next[idx] = { ...next[idx], [field]: value };
    setLines(next);
  }

  async function handleCreate(e: React.FormEvent, asConfirmed: boolean) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await apiRequest("/challans", {
        method: "POST",
        body: {
          customer_id: parseInt(customerId, 10),
          status: asConfirmed ? "Confirmed" : "Draft",
          items: lines
            .filter((l) => l.product_id)
            .map((l) => ({ product_id: parseInt(l.product_id, 10), quantity: parseInt(l.quantity, 10) })),
        },
      });
      setShowForm(false);
      setCustomerId("");
      setLines([{ product_id: "", quantity: "1" }]);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Sales Challans</h1>
        {canCreate && (
          <button className="btn-primary" onClick={() => (showForm ? setShowForm(false) : openForm())}>
            {showForm ? "Cancel" : "+ New Challan"}
          </button>
        )}
      </div>

      {error && <div className="alert-error">{error}</div>}

      {showForm && (
        <form className="card">
          <label>Customer *</label>
          <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
            <option value="">Select customer</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.mobile}
              </option>
            ))}
          </select>

          <h4>Products</h4>
          {lines.map((line, idx) => (
            <div className="line-item-row" key={idx}>
              <select value={line.product_id} onChange={(e) => updateLine(idx, "product_id", e.target.value)}>
                <option value="">Select product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku}) — stock: {p.current_stock}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={line.quantity}
                onChange={(e) => updateLine(idx, "quantity", e.target.value)}
                style={{ width: 90 }}
              />
              {lines.length > 1 && (
                <button type="button" className="btn-link" onClick={() => removeLine(idx)}>
                  Remove
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn-secondary" onClick={addLine}>
            + Add Line
          </button>

          <div className="modal-actions" style={{ marginTop: 16 }}>
            <button className="btn-secondary" onClick={(e) => handleCreate(e, false)} disabled={submitting}>
              Save as Draft
            </button>
            <button className="btn-primary" onClick={(e) => handleCreate(e, true)} disabled={submitting}>
              Save &amp; Confirm
            </button>
          </div>
        </form>
      )}

      <div className="filter-bar">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option>Draft</option>
          <option>Confirmed</option>
          <option>Cancelled</option>
        </select>
      </div>

      {loading ? (
        <p>Loading...</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Challan #</th>
              <th>Customer</th>
              <th>Total Qty</th>
              <th>Status</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {challans.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link to={`/challans/${c.id}`}>{c.challan_number}</Link>
                </td>
                <td>{c.customer_name}</td>
                <td>{c.total_quantity}</td>
                <td>
                  <span className={`badge badge-${c.status.toLowerCase()}`}>{c.status}</span>
                </td>
                <td>{new Date(c.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
            {challans.length === 0 && (
              <tr>
                <td colSpan={5}>No challans found.</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
