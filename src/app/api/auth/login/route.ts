import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  createSession,
  getCookieOptions,
  SESSION_COOKIE_NAME,
  verifyPassword,
  verifySameOrigin,
} from "@/server/auth";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { resolvePermissions } from "@/server/rbac";
import { writeAuditLog } from "@/server/audit";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const body = loginSchema.parse(await req.json());
    const email = body.email.trim().toLowerCase();
    const ip = req.headers.get("x-forwarded-for") || "local";
    const rateKey = `${ip}:${email}`;
    checkLoginRateLimit(rateKey);

    const user = await prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });

    if (!user || !user.isActive) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password"
      );
    }

    const valid = await verifyPassword(body.password, user.passwordHash);
    if (!valid) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password"
      );
    }

    clearLoginRateLimit(rateKey);
    const { rawToken, expiresAt } = await createSession(user.id, {
      ipAddress: ip,
      userAgent: req.headers.get("user-agent"),
    });

    await writeAuditLog({
      branchId: user.branchId,
      actorUserId: user.id,
      action: "USER_LOGIN",
      entityType: "USER",
      entityId: user.id,
      ipAddress: ip,
    });

    const permissions = resolvePermissions(
      user.role.code,
      user.role.permissions,
      user.customPermissions
    );

    const res = jsonOk({
      user: {
        id: user.id,
        branchId: user.branchId,
        name: user.name,
        email: user.email,
        roleCode: user.role.code,
        customerId: user.customerId,
        permissions,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, rawToken, getCookieOptions(expiresAt));
    return res;
  } catch (err) {
    return jsonError(err);
  }
}
