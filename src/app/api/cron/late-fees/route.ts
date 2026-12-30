import crypto from "crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { runLateFeeJobForBranch } from "@/server/services/late-fee.service";

/**
 * Vercel Cron endpoint for idempotent daily late-fee execution across active branches.
 * Protected by CRON_SECRET Bearer token when configured.
 */
export async function GET(req: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      throw new AppError(
        503,
        "CRON_SECRET_MISSING",
        "CRON_SECRET environment variable must be configured to invoke scheduled cron jobs"
      );
    }

    const authHeader = req.headers.get("authorization") || "";
    const expected = `Bearer ${secret}`;
    const validLen = authHeader.length === expected.length;
    const isValid =
      validLen &&
      crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected));

    if (!isValid) {
      throw new AppError(401, "UNAUTHORIZED_CRON", "Invalid cron bearer token");
    }

    const branches = await prisma.branch.findMany({
      where: { isActive: true },
    });
    const summaries = [];
    const now = new Date();
    for (const b of branches) {
      const summary = await runLateFeeJobForBranch(b.id, now);
      summaries.push({ branchCode: b.code, summary });
    }

    return jsonOk({
      executedAt: now.toISOString(),
      branchCount: branches.length,
      summaries,
    });
  } catch (err) {
    return jsonError(err);
  }
}
