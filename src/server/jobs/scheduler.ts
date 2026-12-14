import cron from "node-cron";
import { prisma } from "../db";
import { runLateFeeJobForBranch } from "../services/late-fee.service";

const globalForCron = globalThis as unknown as {
  khusiCronStarted?: boolean;
};

/**
 * Starts daily idempotent scheduled tasks (late fees & due reminders) when enabled.
 */
export function ensureSchedulerStarted(): void {
  if (globalForCron.khusiCronStarted) return;
  if (process.env.ENABLE_CRON_SCHEDULER !== "true") return;

  globalForCron.khusiCronStarted = true;

  // Runs daily at 01:05 AM IST
  cron.schedule("5 1 * * *", async () => {
    try {
      const branches = await prisma.branch.findMany({
        where: { isActive: true },
      });
      for (const b of branches) {
        await runLateFeeJobForBranch(b.id, new Date());
      }
    } catch (err) {
      console.error("[CRON_LATE_FEE_ERROR]", err);
    }
  });
}
