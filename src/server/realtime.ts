import { EventEmitter } from "events";
import { Client } from "pg";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { serializeJson } from "./errors";

export interface RealtimePayload {
  id: number;
  branchId: string;
  customerId: string | null;
  eventType: string;
  payload: unknown;
  createdAt: string;
}

const globalForBus = globalThis as unknown as {
  khusiEmitter?: EventEmitter;
  pgListenerStarted?: boolean;
};

const emitter = globalForBus.khusiEmitter ?? new EventEmitter();
emitter.setMaxListeners(200);
if (!globalForBus.khusiEmitter) {
  globalForBus.khusiEmitter = emitter;
}

/**
 * Ensures a dedicated PostgreSQL LISTEN client propagates events across workers/instances.
 */
export async function ensurePgRealtimeListener(): Promise<void> {
  if (globalForBus.pgListenerStarted) return;
  globalForBus.pgListenerStarted = true;

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return;

  try {
    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    await client.query("LISTEN khusi_events");
    client.on("notification", (msg) => {
      if (msg.channel === "khusi_events" && msg.payload) {
        try {
          const parsed = JSON.parse(msg.payload) as RealtimePayload;
          emitter.emit("event", parsed);
        } catch {
          // Ignore malformed notification payload
        }
      }
    });
    client.on("error", () => {
      globalForBus.pgListenerStarted = false;
    });
  } catch {
    globalForBus.pgListenerStarted = false;
  }
}

/**
 * Persists a realtime event cursor row and triggers PostgreSQL NOTIFY + local bus fanout.
 */
export async function publishRealtimeEvent(
  input: {
    branchId: string;
    customerId?: string | null;
    eventType: string;
    payload: unknown;
  },
  tx?: Prisma.TransactionClient
): Promise<RealtimePayload> {
  const client = tx ?? prisma;
  const serialized = serializeJson(input.payload) as Prisma.InputJsonValue;

  const record = await client.realtimeEvent.create({
    data: {
      branchId: input.branchId,
      customerId: input.customerId ?? null,
      eventType: input.eventType,
      payloadJson: serialized,
    },
  });

  const event: RealtimePayload = {
    id: record.id,
    branchId: record.branchId,
    customerId: record.customerId,
    eventType: record.eventType,
    payload: serialized,
    createdAt: record.createdAt.toISOString(),
  };

  // Emit locally immediately so single-instance latency is sub-50ms
  emitter.emit("event", event);

  // Also broadcast via PostgreSQL NOTIFY for multi-process SSE clients
  try {
    await client.$executeRaw`SELECT pg_notify('khusi_events', ${JSON.stringify(event)})`;
  } catch {
    // Non-fatal if PG NOTIFY unavailable in unit context
  }

  return event;
}

export function subscribeRealtimeEvents(
  listener: (event: RealtimePayload) => void
): () => void {
  emitter.on("event", listener);
  return () => {
    emitter.off("event", listener);
  };
}
