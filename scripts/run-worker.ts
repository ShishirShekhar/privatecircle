import { getDb } from "../src/lib/db";
import { runWorkerCycle } from "../src/lib/lifecycle-worker";

const runOnce = process.argv.includes("--once");
const intervalMs = Math.max(10_000, Number(process.env.WORKER_INTERVAL_MS ?? "60000"));

let stopped = false;

async function tick() {
  const db = getDb();
  const result = await runWorkerCycle(db, new Date());
  console.log(
    JSON.stringify({
      event: "worker_cycle",
      rotation: result.rotation,
      inactivity: result.inactivity,
      email: result.email,
      at: new Date().toISOString(),
    }),
  );
}

async function main() {
  if (runOnce) {
    await tick();
    process.exit(0);
  }

  process.on("SIGINT", () => {
    stopped = true;
  });
  process.on("SIGTERM", () => {
    stopped = true;
  });

  console.log(`PrivateCircle worker started (interval ${intervalMs}ms).`);
  while (!stopped) {
    try {
      await tick();
    } catch (error) {
      console.error(JSON.stringify({ event: "worker_cycle_error", message: error instanceof Error ? error.message : String(error) }));
    }
    if (stopped) break;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
