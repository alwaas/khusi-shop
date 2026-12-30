import { NextRequest } from "next/server";
import { z } from "zod";
import { RoleCode } from "@prisma/client";
import { prisma } from "@/server/db";
import {
  hashPassword,
  requireSessionUser,
  verifySameOrigin,
} from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { writeAuditLog } from "@/server/audit";

const createUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  phone: z.string().max(20).optional().nullable(),
  password: z.string().min(8).max(100),
  roleCode: z.enum(["OWNER", "STAFF", "ACCOUNTANT", "CUSTOMER"]),
  customerId: z.string().optional().nullable(),
});

const patchUserSchema = z.object({
  userId: z.string().min(1),
  name: z.string().min(2).max(100).optional(),
  phone: z.string().max(20).optional().nullable(),
  isActive: z.boolean().optional(),
  roleCode: z.enum(["OWNER", "STAFF", "ACCOUNTANT", "CUSTOMER"]).optional(),
  grantPermissions: z.array(z.string()).optional(),
  revokePermissions: z.array(z.string()).optional(),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_USERS);

    const [users, roles] = await Promise.all([
      prisma.user.findMany({
        where: { branchId: user.branchId },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          isActive: true,
          lastLoginAt: true,
          customerId: true,
          customPermissions: true,
          role: { select: { code: true, name: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.role.findMany({ orderBy: { code: "asc" } }),
    ]);

    return jsonOk({ users, roles });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_USERS);

    const parsed = createUserSchema.parse(await req.json());
    const email = parsed.email.trim().toLowerCase();

    const dup = await prisma.user.findUnique({ where: { email } });
    if (dup) {
      throw new AppError(
        409,
        "DUPLICATE_EMAIL",
        "A user with this email already exists"
      );
    }

    const role = await prisma.role.findUnique({
      where: { code: parsed.roleCode as RoleCode },
    });
    if (!role) {
      throw new AppError(400, "INVALID_ROLE", "Role not found");
    }

    const passwordHash = await hashPassword(parsed.password);
    const created = await prisma.user.create({
      data: {
        branchId: user.branchId,
        roleId: role.id,
        customerId:
          parsed.roleCode === "CUSTOMER" ? parsed.customerId || null : null,
        name: parsed.name.trim(),
        email,
        phone: parsed.phone?.trim() || null,
        passwordHash,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        role: { select: { code: true, name: true } },
      },
    });

    await writeAuditLog({
      branchId: user.branchId,
      actorUserId: user.id,
      action: "USER_CREATED",
      entityType: "USER",
      entityId: created.id,
      metadata: { email, roleCode: parsed.roleCode },
    });

    return jsonOk({ user: created }, 201);
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_USERS);

    const body = patchUserSchema.parse(await req.json());
    const target = await prisma.user.findFirst({
      where: { id: body.userId, branchId: user.branchId },
    });
    if (!target) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }

    let roleId = target.roleId;
    if (body.roleCode) {
      const role = await prisma.role.findUnique({
        where: { code: body.roleCode as RoleCode },
      });
      if (role) roleId = role.id;
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: {
        roleId,
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.phone !== undefined
          ? { phone: body.phone?.trim() || null }
          : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.grantPermissions || body.revokePermissions
          ? {
              customPermissions: {
                grant: body.grantPermissions ?? [],
                revoke: body.revokePermissions ?? [],
              },
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        role: { select: { code: true, name: true } },
      },
    });

    await writeAuditLog({
      branchId: user.branchId,
      actorUserId: user.id,
      action: "USER_UPDATED",
      entityType: "USER",
      entityId: target.id,
      metadata: { isActive: updated.isActive, roleCode: updated.role.code },
    });

    return jsonOk({ user: updated });
  } catch (err) {
    return jsonError(err);
  }
}
