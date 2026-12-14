import { NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { jsonError } from "@/server/errors";
import {
  ensurePgRealtimeListener,
  subscribeRealtimeEvents,
  type RealtimePayload,
} from "@/server/realtime";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    await ensurePgRealtimeListener();

    const lastEventIdHeader = req.headers.get("last-event-id");
    const sinceParam = req.nextUrl.searchParams.get("since");
    const sinceId = Number(lastEventIdHeader || sinceParam || "0") || 0;

    const encoder = new TextEncoder();
    let cleanup: (() => void) | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

    const stream = new ReadableStream({
      async start(controller) {
        const sendEvent = (ev: RealtimePayload) => {
          if (ev.branchId !== user.branchId) return;
          if (user.roleCode === "CUSTOMER" && ev.customerId !== user.customerId)
            return;
          const chunk = `id: ${ev.id}\nevent: ${ev.eventType}\ndata: ${JSON.stringify(ev)}\n\n`;
          controller.enqueue(encoder.encode(chunk));
        };

        // Replay missed events if client reconnected with a cursor
        if (sinceId > 0) {
          const missed = await prisma.realtimeEvent.findMany({
            where: {
              branchId: user.branchId,
              id: { gt: sinceId },
              ...(user.roleCode === "CUSTOMER"
                ? { customerId: user.customerId || "__none__" }
                : {}),
            },
            orderBy: { id: "asc" },
            take: 100,
          });
          for (const m of missed) {
            sendEvent({
              id: m.id,
              branchId: m.branchId,
              customerId: m.customerId,
              eventType: m.eventType,
              payload: m.payloadJson,
              createdAt: m.createdAt.toISOString(),
            });
          }
        }

        // Send initial connected ping with latest cursor
        const latest = await prisma.realtimeEvent.findFirst({
          where: { branchId: user.branchId },
          orderBy: { id: "desc" },
          select: { id: true },
        });
        controller.enqueue(
          encoder.encode(
            `event: connected\ndata: ${JSON.stringify({ cursor: latest?.id ?? 0 })}\n\n`
          )
        );

        const unsubscribe = subscribeRealtimeEvents(sendEvent);
        heartbeatTimer = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(`: keepalive\n\n`));
          } catch {
            // Stream closed
          }
        }, 15000);

        cleanup = () => {
          unsubscribe();
          if (heartbeatTimer) clearInterval(heartbeatTimer);
        };
      },
      cancel() {
        cleanup?.();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
