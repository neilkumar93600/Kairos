import { Worker, type Job } from "bullmq";
import { sql } from "drizzle-orm";
import { closeDb, db, sizeDbPool } from "./db/client";
import { startOutboxDrain } from "./durable/outbox";
import { env, setProcessRole } from "./lib/env";
import { closeServer, deadline, onShutdown, serveHealth, startHeartbeat } from "./lib/lifecycle";
import { logger } from "./lib/logger";
import { gatewayFlags, getFlags } from "./lib/flags";
import { configureGateway } from "./llm/gateway";
import { startMetricsFlush } from "./lib/metrics";
import { assertNoEviction, redis } from "./lib/redis";
import { captureJobFailure, initSentry } from "./lib/sentry";
import { processClassifyEmail } from "./jobs/classify-email";
import { processCostRollup } from "./jobs/cost-rollup";
import { processLedgerWatch } from "./jobs/ledger-watch";
import { processNotify } from "./jobs/notify";
import { processRender } from "./jobs/render";
import { processParseResume } from "./jobs/parse-resume";
import { processPollBoards } from "./jobs/poll-boards";
import { closeQueues, queue, QUEUES, workerConcurrency, workerOptions, type QueueName } from "./jobs/queues";
import { processMaintenance, SCHEDULES } from "./jobs/schedules";
import { processRankUser, processScoreMatches, processScoreUser } from "./jobs/score-matches";
import { processTailorApplication } from "./jobs/tailor-application";
import { processStoredEvent } from "./services/billing-events";

setProcessRole("worker");
initSentry("worker");
// Kill switches, pins, canaries and shadows from ops_flags, read through the 10 s flag cache (03-agent-runtime 4.5).
configureGateway({ flags: gatewayFlags });

/** Background worker: polling, scoring, tailoring, resume parsing, reply tagging and the maintenance schedules. */
const handlers: Partial<Record<QueueName, (job: Job) => Promise<unknown>>> = {
  [QUEUES.pollBoards]: processPollBoards,
  [QUEUES.scoreMatches]: processScoreMatches,
  [QUEUES.scoreUser]: processScoreUser,
  [QUEUES.rankUser]: processRankUser,
  [QUEUES.tailorApplication]: processTailorApplication,
  [QUEUES.parseResume]: processParseResume,
  [QUEUES.classifyEmail]: processClassifyEmail,
  [QUEUES.costRollup]: processCostRollup,
  [QUEUES.ledgerWatch]: processLedgerWatch,
  [QUEUES.maintenance]: processMaintenance,
  [QUEUES.notify]: processNotify,
  [QUEUES.render]: processRender,
  [QUEUES.stripe]: (job) => processStoredEvent(db(), (job.data as { eventId: string }).eventId),
};

// A Redis that evicts loses jobs silently: refuse to start (platform-68). 10 s, so a Redis that is down fails the boot too.
await deadline(assertNoEviction(), 10_000);
const concurrency = workerConcurrency(env().QUEUE_CONCURRENCY);
// One connection per job slot plus the health check, the scheduler upserts and the outbox drain (scale-v12, WP-22).
const slots = Object.keys(handlers).reduce((n, name) => n + concurrency[name as QueueName]!, 0);
sizeDbPool(slots + 3);
// After the pool is sized, before any worker takes a job: see api.ts.
await deadline(getFlags(), 5_000).catch((err: unknown) => logger.warn({ err }, "flags not read at boot; model calls refused until they are"));

const workers = (Object.entries(handlers) as [QueueName, (job: Job) => Promise<unknown>][]).map(([name, run]) => {
  const worker = new Worker(name, run, workerOptions(name, concurrency[name]!));
  worker.on("failed", (job, err) => {
    logger.error({ queue: name, jobId: job?.id, err }, "job failed");
    captureJobFailure(name, job, err);
  });
  return worker;
});

for (const s of SCHEDULES) await queue(s.queue).upsertJobScheduler(s.id, s.repeat, { name: s.id, data: { schedule: true } });
logger.info({ concurrency, dbPool: slots + 3 }, "worker started");

/** Postgres, the Redis connection of a consumer (ioredis "ready") and every consumer still running. */
const checks = {
  database: async () => void (await db().execute(sql`select 1`)),
  redis: async () => {
    if ((await workers[0]!.backend.client).status !== "ready") throw new Error("redis not ready");
  },
  consumers: async () => {
    if (!workers.every((w) => w.isRunning())) throw new Error("a consumer stopped");
  },
};
const health = serveHealth(env().PORT, checks);
startHeartbeat(env().HEARTBEAT_URL, checks);

// 30 s for jobs in flight (architecture D9); a job still running then is retried by BullMQ as stalled.
const stopMetrics = startMetricsFlush();
const stopDrain = startOutboxDrain();
onShutdown("worker", 30_000, () => Promise.all([stopDrain(), ...workers.map((w) => w.close())]), async () => {
  await stopMetrics();
  await Promise.allSettled([closeServer(health), closeQueues().then(() => redis().quit()), closeDb()]);
});
