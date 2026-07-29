import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import { useAuth } from "../api/AuthContext";

export default function CustomerDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const canEdit = user?.role === "Admin" || user?.role === "Sales";

  const [customer, setCustomer] = useState<any>(null);
  const [followups, setFollowups] = useState<any[]>([]);
  const [note, setNote] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const data = await apiRequest(`/customers/${id}`);
      setCustomer(data.customer);
      setFollowups(data.followups);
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

  async function handleAddFollowup(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await apiRequest(`/customers/${id}/followups`, {
        method: "POST",
        body: { note, follow_up_date: followUpDate || undefined },
      });
      setNote("");
      setFollowUpDate("");
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="page">Loading...</div>;
  if (!customer) return <div className="page">Customer not found.</div>;

  return (
    <div className="page">
      <Link to="/customers" className="back-link">
        ← Back to Customers
      </Link>
      <h1>{customer.name}</h1>
      {error && <div className="alert-error">{error}</div>}

      <div className="card detail-grid">
        <div>
          <strong>Mobile</strong>
          <p>{customer.mobile}</p>
        </div>
        <div>
          <strong>Email</strong>
          <p>{customer.email || "-"}</p>
        </div>
        <div>
          <strong>Business Name</strong>
          <p>{customer.business_name || "-"}</p>
        </div>
        <div>
          <strong>GST Number</strong>
          <p>{customer.gst_number || "-"}</p>
        </div>
        <div>
          <strong>Type</strong>
          <p>{customer.customer_type}</p>
        </div>
        <div>
          <strong>Status</strong>
          <p>
            <span className={`badge badge-${customer.status.toLowerCase()}`}>{customer.status}</span>
          </p>
        </div>
        <div>
          <strong>Address</strong>
          <p>{customer.address || "-"}</p>
        </div>
        <div>
          <strong>Next Follow-up</strong>
          <p>{customer.follow_up_date ? new Date(customer.follow_up_date).toLocaleDateString() : "-"}</p>
        </div>
      </div>

      <h2>Follow-up Notes</h2>
      {canEdit && (
        <form className="card form-grid" onSubmit={handleAddFollowup}>
          <div className="span-2">
            <label>Note *</label>
            <textarea required value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div>
            <label>Next follow-up date (optional)</label>
            <input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
          </div>
          <div>
            <button className="btn-primary" type="submit" disabled={submitting}>
              {submitting ? "Saving..." : "Add Follow-up"}
            </button>
          </div>
        </form>
      )}

      <ul className="timeline">
        {followups.map((f) => (
          <li key={f.id}>
            <div className="timeline-date">{new Date(f.created_at).toLocaleString()}</div>
            <div>{f.note}</div>
            <div className="timeline-meta">
              by {f.created_by_name || "Unknown"}
              {f.follow_up_date && ` · next follow-up: ${new Date(f.follow_up_date).toLocaleDateString()}`}
            </div>
          </li>
        ))}
        {followups.length === 0 && <li>No follow-up notes yet.</li>}
      </ul>
    </div>
  );
}
