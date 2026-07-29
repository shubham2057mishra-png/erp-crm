import React, { createContext, useContext, useState, useCallback } from "react";
import { apiRequest, setToken, setStoredUser, getStoredUser, getStoredUser as _getStoredUser } from "./client";

interface User {
  id: number;
  name: string;
  email: string;
  role: "Admin" | "Sales" | "Warehouse" | "Accounts";
}

interface AuthContextValue {
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(getStoredUser());

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest("/auth/login", { method: "POST", body: { email, password } });
    setToken(data.token);
    setStoredUser(data.user);
    setUser(data.user);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setStoredUser(null);
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
