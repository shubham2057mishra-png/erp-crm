import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { useAuth } from "../api/AuthContext";

const emptyForm = {
  name: "",
  sku: "",
  category: "",
  unit_price: "",
  current_stock: "0",
  min_stock_alert: "0",
  location: "",
};

export default function Products() {
  const { user } = useAuth();
  const canEdit = user?.role === "Admin" || user?.role === "Warehouse";

  const [products, setProducts] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [movementProduct, setMovementProduct] = useState<any>(null);
  const [movementForm, setMovementForm] = useState({ quantity: "", movement_type: "IN", reason: "" });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (lowStockOnly) params.set("lowStock", "true");
      const data = await apiRequest(`/products?${params.toString()}`);
      setProducts(data.data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lowStockOnly]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    load();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await apiRequest("/products", {
        method: "POST",
        body: {
          ...form,
          unit_price: parseFloat(form.unit_price),
          current_stock: parseInt(form.current_stock, 10),
          min_stock_alert: parseInt(form.min_stock_alert, 10),
        },
      });
      setForm(emptyForm);
      setShowForm(false);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMovementSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await apiRequest(`/products/${movementProduct.id}/stock-movements`, {
        method: "POST",
        body: {
          quantity: parseInt(movementForm.quantity, 10),
          movement_type: movementForm.movement_type,
          reason: movementForm.reason,
        },
      });
      setMovementProduct(null);
      setMovementForm({ quantity: "", movement_type: "IN", reason: "" });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Products &amp; Inventory</h1>
        {canEdit && (
          <button className="btn-primary" onClick={() => setShowForm((s) => !s)}>
            {showForm ? "Cancel" : "+ Add Product"}
          </button>
        )}
      </div>

      {error && <div className="alert-error">{error}</div>}

      {showForm && (
        <form className="card form-grid" onSubmit={handleCreate}>
          <div>
            <label>Product Name *</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label>SKU/Code *</label>
            <input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
          </div>
          <div>
            <label>Category</label>
            <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
          </div>
          <div>
            <label>Unit Price *</label>
            <input
              required
              type="number"
              step="0.01"
              value={form.unit_price}
              onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
            />
          </div>
          <div>
            <label>Current Stock</label>
            <input
              type="number"
              value={form.current_stock}
              onChange={(e) => setForm({ ...form, current_stock: e.target.value })}
            />
          </div>
          <div>
            <label>Minimum Stock Alert</label>
            <input
              type="number"
              value={form.min_stock_alert}
              onChange={(e) => setForm({ ...form, min_stock_alert: e.target.value })}
            />
          </div>
          <div>
            <label>Location/Warehouse</label>
            <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          </div>
          <div className="span-2">
            <button className="btn-primary" type="submit" disabled={submitting}>
              {submitting ? "Saving..." : "Save Product"}
            </button>
          </div>
        </form>
      )}

      <form className="filter-bar" onSubmit={handleSearchSubmit}>
        <input placeholder="Search name or SKU..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="checkbox-label">
          <input type="checkbox" checked={lowStockOnly} onChange={(e) => setLowStockOnly(e.target.checked)} />
          Low stock only
        </label>
        <button className="btn-secondary" type="submit">
          Search
        </button>
      </form>

      {loading ? (
        <p>Loading...</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>SKU</th>
              <th>Category</th>
              <th>Unit Price</th>
              <th>Stock</th>
              <th>Location</th>
              {canEdit && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{p.sku}</td>
                <td>{p.category || "-"}</td>
                <td>{Number(p.unit_price).toFixed(2)}</td>
                <td>
                  <span className={p.current_stock <= p.min_stock_alert ? "badge badge-lowstock" : ""}>
                    {p.current_stock}
                  </span>
                </td>
                <td>{p.location || "-"}</td>
                {canEdit && (
                  <td>
                    <button className="btn-link" onClick={() => setMovementProduct(p)}>
                      Adjust Stock
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {products.length === 0 && (
              <tr>
                <td colSpan={7}>No products found.</td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {movementProduct && (
        <div className="modal-overlay" onClick={() => setMovementProduct(null)}>
          <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={handleMovementSubmit}>
            <h3>Adjust Stock — {movementProduct.name}</h3>
            <p>Current stock: {movementProduct.current_stock}</p>
            <label>Movement Type</label>
            <select
              value={movementForm.movement_type}
              onChange={(e) => setMovementForm({ ...movementForm, movement_type: e.target.value })}
            >
              <option value="IN">IN (stock received)</option>
              <option value="OUT">OUT (stock removed)</option>
            </select>
            <label>Quantity</label>
            <input
              type="number"
              min={1}
              required
              value={movementForm.quantity}
              onChange={(e) => setMovementForm({ ...movementForm, quantity: e.target.value })}
            />
            <label>Reason</label>
            <input
              required
              placeholder="e.g. New purchase received, damaged stock, stock count correction"
              value={movementForm.reason}
              onChange={(e) => setMovementForm({ ...movementForm, reason: e.target.value })}
            />
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setMovementProduct(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Movement
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
