const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

function getToken(): string | null {
  return localStorage.getItem("erp_token");
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem("erp_token", token);
  else localStorage.removeItem("erp_token");
}

export function getStoredUser(): any | null {
  const raw = localStorage.getItem("erp_user");
  return raw ? JSON.parse(raw) : null;
}

export function setStoredUser(user: any | null) {
  if (user) localStorage.setItem("erp_user", JSON.stringify(user));
  else localStorage.removeItem("erp_user");
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: any;
}

export async function apiRequest(path: string, options: RequestOptions = {}) {
  const token = getToken();

  const res = await fetch(`${API_URL}${path}`, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const message = data?.error || `Request failed with status ${res.status}`;
    throw new Error(message);
  }

  return data;
}
