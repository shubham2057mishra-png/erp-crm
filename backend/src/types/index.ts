export type Role = "Admin" | "Sales" | "Warehouse" | "Accounts";

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: Role;
}

// Extend Express Request with the authenticated user, set by the auth middleware.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
