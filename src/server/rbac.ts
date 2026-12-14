import type { RoleCode } from "@prisma/client";
import { AppError } from "./errors";

export const PERMISSIONS = {
  VIEW_INVENTORY: "VIEW_INVENTORY",
  MANAGE_ITEMS: "MANAGE_ITEMS",
  VIEW_PURCHASE_COST: "VIEW_PURCHASE_COST",
  ADJUST_STOCK: "ADJUST_STOCK",
  CREATE_PURCHASE: "CREATE_PURCHASE",
  IMPORT_STOCK: "IMPORT_STOCK",
  CREATE_SALE: "CREATE_SALE",
  VIEW_ALL_SALES: "VIEW_ALL_SALES",
  MANAGE_CUSTOMERS: "MANAGE_CUSTOMERS",
  VIEW_LEDGER: "VIEW_LEDGER",
  SUBMIT_PAYMENT: "SUBMIT_PAYMENT",
  VERIFY_PAYMENTS: "VERIFY_PAYMENTS",
  PROCESS_RETURN: "PROCESS_RETURN",
  VIEW_REPORTS: "VIEW_REPORTS",
  VIEW_PROFIT: "VIEW_PROFIT",
  MANAGE_LATE_FEES: "MANAGE_LATE_FEES",
  SEND_NOTIFICATIONS: "SEND_NOTIFICATIONS",
  MANAGE_USERS: "MANAGE_USERS",
  MANAGE_SETTINGS: "MANAGE_SETTINGS",
  VIEW_AUDIT_LOGS: "VIEW_AUDIT_LOGS",
  EXPORT_DATA: "EXPORT_DATA",
  PORTAL_ACCESS: "PORTAL_ACCESS",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleCode, Permission[]> = {
  OWNER: Object.values(PERMISSIONS),
  ACCOUNTANT: [
    PERMISSIONS.VIEW_INVENTORY,
    PERMISSIONS.MANAGE_ITEMS,
    PERMISSIONS.VIEW_PURCHASE_COST,
    PERMISSIONS.ADJUST_STOCK,
    PERMISSIONS.CREATE_PURCHASE,
    PERMISSIONS.IMPORT_STOCK,
    PERMISSIONS.CREATE_SALE,
    PERMISSIONS.VIEW_ALL_SALES,
    PERMISSIONS.MANAGE_CUSTOMERS,
    PERMISSIONS.VIEW_LEDGER,
    PERMISSIONS.SUBMIT_PAYMENT,
    PERMISSIONS.VERIFY_PAYMENTS,
    PERMISSIONS.PROCESS_RETURN,
    PERMISSIONS.VIEW_REPORTS,
    PERMISSIONS.VIEW_PROFIT,
    PERMISSIONS.MANAGE_LATE_FEES,
    PERMISSIONS.SEND_NOTIFICATIONS,
    PERMISSIONS.VIEW_AUDIT_LOGS,
    PERMISSIONS.EXPORT_DATA,
  ],
  STAFF: [
    PERMISSIONS.VIEW_INVENTORY,
    PERMISSIONS.CREATE_SALE,
    PERMISSIONS.VIEW_ALL_SALES,
    PERMISSIONS.MANAGE_CUSTOMERS,
    PERMISSIONS.VIEW_LEDGER,
    PERMISSIONS.SUBMIT_PAYMENT,
    PERMISSIONS.SEND_NOTIFICATIONS,
  ],
  CUSTOMER: [PERMISSIONS.PORTAL_ACCESS],
};

export interface AuthUser {
  id: string;
  branchId: string;
  roleCode: RoleCode;
  customerId: string | null;
  name: string;
  email: string;
  permissions: Permission[];
}

export function resolvePermissions(
  roleCode: RoleCode,
  rolePermissionsJson: unknown,
  customPermissionsJson: unknown
): Permission[] {
  const base = Array.isArray(rolePermissionsJson)
    ? (rolePermissionsJson as Permission[])
    : (DEFAULT_ROLE_PERMISSIONS[roleCode] ?? []);

  if (customPermissionsJson && typeof customPermissionsJson === "object") {
    const custom = customPermissionsJson as {
      grant?: Permission[];
      revoke?: Permission[];
    };
    const set = new Set<Permission>(base);
    for (const p of custom.grant ?? []) set.add(p);
    for (const p of custom.revoke ?? []) set.delete(p);
    return Array.from(set);
  }
  return Array.from(new Set(base));
}

export function hasPermission(user: AuthUser, permission: Permission): boolean {
  if (user.roleCode === "OWNER") return true;
  return user.permissions.includes(permission);
}

export function requirePermission(
  user: AuthUser,
  permission: Permission
): void {
  if (!hasPermission(user, permission)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      `Missing required permission: ${permission}`
    );
  }
}

export function requireShopStaff(user: AuthUser): void {
  if (user.roleCode === "CUSTOMER") {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Customer portal accounts cannot access shop ERP routes"
    );
  }
}

/**
 * Strips purchase cost and profit fields from variant DTOs if user lacks VIEW_PURCHASE_COST.
 */
export function sanitizeVariantForUser<
  T extends { purchasePricePaise?: bigint | number | null },
>(
  variant: T,
  user: AuthUser
): Omit<T, "purchasePricePaise"> & {
  purchasePricePaise?: bigint | number | null;
} {
  if (hasPermission(user, PERMISSIONS.VIEW_PURCHASE_COST)) {
    return variant;
  }
  const rest = { ...variant };
  delete rest.purchasePricePaise;
  return rest;
}
