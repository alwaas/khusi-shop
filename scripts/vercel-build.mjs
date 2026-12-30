import { execSync } from "node:child_process";

/**
 * Runs a build-time command while inheriting stdio cleanly.
 */
function runStep(command, envOverride = {}) {
  console.log(`[vercel-build] Running: ${command}`);
  execSync(command, {
    stdio: "inherit",
    env: { ...process.env, ...envOverride },
  });
}

function main() {
  runStep("pnpm exec prisma generate");

  const directDbUrl =
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL;

  if (directDbUrl) {
    runStep("pnpm exec prisma migrate deploy", { DATABASE_URL: directDbUrl });
    // Run idempotent seed on production builds (runSeed skips cleanly once >=50 items exist)
    if (
      process.env.VERCEL_ENV === "production" ||
      process.env.RUN_VERCEL_SEED === "true"
    ) {
      runStep("pnpm exec tsx prisma/seed.ts", { DATABASE_URL: directDbUrl });
    }
  } else {
    console.warn(
      "[vercel-build] No database URL detected in environment; skipping migrate deploy and seed."
    );
  }

  runStep("pnpm exec next build");
}

main();
