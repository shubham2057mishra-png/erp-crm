import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import { useAuth } from "../api/AuthContext";

export default function ChallanDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const canAct = user?.role === "Admin" || user?.role === "Sales";

  const [challan, setChallan] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const data = await apiRequest(`/challans/${id}`);
      setChallan(data.challan);
      setItems(data.items);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function handleConfirm() {
    setActing(true);
    setError("");
    try {
      await apiRequest(`/challans/${id}/confirm`, { method: "POST" });
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActing(false);
    }
  }

  async function handleCancel() {
    if (!confirm("Cancel this challan? If confirmed, stock will be restored.")) return;
    setActing(true);
    setError("");
    try {
      await apiRequest(`/challans/${id}/cancel`, { method: "POST" });
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActing(false);
    }
  }

  if (loading) return <div className="page">Loading...</div>;
  if (!challan) return <div className="page">Challan not found.</div>;

  return (
    <div className="page">
      <Link to="/challans" className="back-link">
        ← Back to Challans
      </Link>
      <div className="page-header">
        <h1>{challan.challan_number}</h1>
        <span className={`badge badge-${challan.status.toLowerCase()}`}>{challan.status}</span>
      </div>

      {error && <div className="alert-error">{error}</div>}

      <div className="card detail-grid">
        <div>
          <strong>Customer</strong>
          <p>
            {challan.customer_name} ({challan.customer_mobile})
          </p>
        </div>
        <div>
          <strong>Total Quantity</strong>
          <p>{challan.total_quantity}</p>
        </div>
        <div>
          <strong>Created</strong>
          <p>{new Date(challan.created_at).toLocaleString()}</p>
        </div>
        <div>
          <strong>Confirmed At</strong>
          <p>{challan.confirmed_at ? new Date(challan.confirmed_at).toLocaleString() : "-"}</p>
        </div>
      </div>

      <h2>Line Items</h2>
      <table className="data-table">
        <thead>
          <tr>
            <th>Product</th>
            <th>SKU</th>
            <th>Unit Price</th>
            <th>Quantity</th>
            <th>Line Total</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id}>
              <td>{it.product_name_snapshot}</td>
              <td>{it.product_sku_snapshot}</td>
              <td>{Number(it.unit_price_snapshot).toFixed(2)}</td>
              <td>{it.quantity}</td>
              <td>{(Number(it.unit_price_snapshot) * it.quantity).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {canAct && challan.status === "Draft" && (
        <div className="modal-actions" style={{ marginTop: 20 }}>
          <button className="btn-primary" onClick={handleConfirm} disabled={acting}>
            {acting ? "Working..." : "Confirm Challan (reduce stock)"}
          </button>
          <button className="btn-secondary" onClick={handleCancel} disabled={acting}>
            Cancel Challan
          </button>
        </div>
      )}

      {canAct && challan.status === "Confirmed" && (
        <div className="modal-actions" style={{ marginTop: 20 }}>
          <button className="btn-secondary" onClick={handleCancel} disabled={acting}>
            Cancel Challan (restore stock)
          </button>
        </div>
      )}
    </div>
  );
}
