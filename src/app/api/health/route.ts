import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { ensureSchedulerStarted } from "@/server/jobs/scheduler";

export async function GET() {
  try {
    ensureSchedulerStarted();
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[HEALTHCHECK_ERROR]", err);
    return NextResponse.json(
      {
        status: "degraded",
        database: "disconnected",
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
