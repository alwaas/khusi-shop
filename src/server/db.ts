import { PrismaClient } from "@prisma/client";

function resolvePrismaDatabaseUrl(): string | undefined {
  const raw = process.env.POSTGRES_PRISMA_URL || process.env.DATABASE_URL;
  if (!raw) return undefined;
  // Neon pooled endpoints use PgBouncer transaction pooling, which requires pgbouncer=true for Prisma
  if (raw.includes("-pooler.") && !raw.includes("pgbouncer=true")) {
    const separator = raw.includes("?") ? "&" : "?";
    return `${raw}${separator}pgbouncer=true`;
  }
  return raw;
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const datasourceUrl = resolvePrismaDatabaseUrl();

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(datasourceUrl ? { datasourceUrl } : {}),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
