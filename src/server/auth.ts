import crypto from "crypto";
import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { prisma } from "./db";
import { AppError } from "./errors";
import { resolvePermissions, type AuthUser } from "./rbac";

export const SESSION_COOKIE_NAME = "khusi_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

// Rate limiting store for auth attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

// Short-lived session cache (5s TTL) + in-flight deduplication to keep concurrent API latency < 300ms
const sessionCache = new Map<string, { user: AuthUser; cachedAt: number }>();
const inFlightSessionLookups = new Map<string, Promise<AuthUser | null>>();
const SESSION_CACHE_TTL_MS = 5000;

export function checkLoginRateLimit(key: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return;
  }
  if (entry.count >= 25) {
    throw new AppError(
      429,
      "RATE_LIMITED",
      "Too many login attempts. Please wait 15 minutes and try again."
    );
  }
  entry.count += 1;
}

export function clearLoginRateLimit(key: string): void {
  loginAttempts.delete(key);
}

/**
 * Hashes a password using Argon2id if native module loads cleanly,
 * with bcryptjs cost-12 fallback for portability across environments.
 */
export async function hashPassword(password: string): Promise<string> {
  try {
    const argon2 = await import("@node-rs/argon2");
    return await argon2.hash(password, {
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  } catch {
    return await bcrypt.hash(password, 12);
  }
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  if (hash.startsWith("$argon2")) {
    const argon2 = await import("@node-rs/argon2");
    return await argon2.verify(hash, password);
  }
  return await bcrypt.compare(password, hash);
}

export function hashSessionToken(rawToken: string): string {
  const secret = process.env.SESSION_SECRET || "dev-khusi-erp-session-secret";
  return crypto.createHmac("sha256", secret).update(rawToken).digest("hex");
}

export async function createSession(
  userId: string,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      ipAddress: meta?.ipAddress ?? null,
      userAgent: meta?.userAgent ?? null,
    },
  });

  await prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: new Date() },
  });

  return { rawToken, expiresAt };
}

export async function revokeSessionByToken(rawToken: string): Promise<void> {
  const tokenHash = hashSessionToken(rawToken);
  sessionCache.delete(tokenHash);
  await prisma.session.deleteMany({ where: { tokenHash } });
}

export function clearAllSessionCaches(): void {
  sessionCache.clear();
}

export async function getSessionUserByToken(
  rawToken: string
): Promise<AuthUser | null> {
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);

  const cached = sessionCache.get(tokenHash);
  if (cached && Date.now() - cached.cachedAt < SESSION_CACHE_TTL_MS) {
    return cached.user;
  }

  const inFlight = inFlightSessionLookups.get(tokenHash);
  if (inFlight) {
    return inFlight;
  }

  const lookupPromise = (async (): Promise<AuthUser | null> => {
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!session || session.expiresAt <= new Date() || !session.user.isActive) {
      sessionCache.delete(tokenHash);
      return null;
    }

    const authUser: AuthUser = {
      id: session.user.id,
      branchId: session.user.branchId,
      roleCode: session.user.role.code,
      customerId: session.user.customerId,
      name: session.user.name,
      email: session.user.email,
      permissions: resolvePermissions(
        session.user.role.code,
        session.user.role.permissions,
        session.user.customPermissions
      ),
    };

    sessionCache.set(tokenHash, { user: authUser, cachedAt: Date.now() });
    return authUser;
  })();

  inFlightSessionLookups.set(tokenHash, lookupPromise);
  try {
    return await lookupPromise;
  } finally {
    inFlightSessionLookups.delete(tokenHash);
  }
}

export async function getOptionalSessionUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;
  return getSessionUserByToken(rawToken);
}

export async function requireSessionUser(): Promise<AuthUser> {
  const user = await getOptionalSessionUser();
  if (!user) {
    throw new AppError(401, "UNAUTHENTICATED", "Authentication required");
  }
  return user;
}

/**
 * Validates same-origin CSRF protection for state-changing requests.
 */
export async function verifySameOrigin(): Promise<void> {
  const hdrs = await headers();
  const origin = hdrs.get("origin");
  const host = hdrs.get("host");
  if (!origin || !host) return;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.host !== host) {
      throw new AppError(
        403,
        "CSRF_REJECTED",
        "Cross-origin state-changing request rejected"
      );
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(403, "CSRF_REJECTED", "Invalid Origin header");
  }
}

export function getCookieOptions(expiresAt: Date) {
  const isProdHttps =
    process.env.NODE_ENV === "production" &&
    (process.env.APP_URL || "").startsWith("https://");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProdHttps,
    path: "/",
    expires: expiresAt,
  };
}
