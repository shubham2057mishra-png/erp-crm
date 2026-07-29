import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { useAuth } from "../api/AuthContext";

export default function Dashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState({
    totalCustomers: 0,
    activeCustomers: 0,
    lowStockProducts: 0,
    draftChallans: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const [customers, activeCustomers, lowStock, draftChallans] = await Promise.all([
          apiRequest("/customers?pageSize=1"),
          apiRequest("/customers?status=Active&pageSize=1"),
          apiRequest("/products?lowStock=true&pageSize=1"),
          apiRequest("/challans?status=Draft&pageSize=1"),
        ]);
        setStats({
          totalCustomers: customers.pagination.total,
          activeCustomers: activeCustomers.pagination.total,
          lowStockProducts: lowStock.pagination.total,
          draftChallans: draftChallans.pagination.total,
        });
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  return (
    <div className="page">
      <h1>Welcome back, {user?.name}</h1>
      <p className="page-subtitle">Role: {user?.role}</p>

      {error && <div className="alert-error">{error}</div>}
      {loading ? (
        <p>Loading dashboard...</p>
      ) : (
        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-value">{stats.totalCustomers}</span>
            <span className="stat-label">Total Customers</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{stats.activeCustomers}</span>
            <span className="stat-label">Active Customers</span>
          </div>
          <div className="stat-card warn">
            <span className="stat-value">{stats.lowStockProducts}</span>
            <span className="stat-label">Low Stock Products</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{stats.draftChallans}</span>
            <span className="stat-label">Draft Challans</span>
          </div>
        </div>
      )}
    </div>
  );
}
