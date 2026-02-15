import { NextRequest } from "next/server";
import { supabase, type Metrics } from "@/lib/supabase";
import { metricsPubSub, type MetricsPayload } from "@/lib/pubsub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_INTERVAL_MS = 15_000;

function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function GET(_req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      // Send hello event with current metrics from DB
      (async () => {
        const { data } = await supabase
          .from("metrics")
          .select("*")
          .eq("id", 1)
          .single<Metrics>();

        if (data) {
          controller.enqueue(
            encoder.encode(
              sseEvent("hello", {
                activeSubs: data.active_subs,
                mrrCents: data.mrr_cents,
                updatedAt: data.updated_at,
                lastMilestoneSubs: data.last_milestone_subs,
                lastMilestoneMrr: data.last_milestone_mrr,
              }),
            ),
          );
        }
      })();

      // Subscribe to live updates
      const unsubscribe = metricsPubSub.subscribe(
        (payload: MetricsPayload) => {
          try {
            controller.enqueue(encoder.encode(sseEvent("metrics", payload)));
          } catch {
            // Client disconnected
          }
        },
      );

      // Heartbeat to keep connection alive through proxies
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        } catch {
          clearInterval(heartbeat);
        }
      }, HEARTBEAT_INTERVAL_MS);

      // Cleanup on cancel
      const originalCancel = controller.close.bind(controller);
      const checkClosed = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(""));
        } catch {
          clearInterval(checkClosed);
          clearInterval(heartbeat);
          unsubscribe();
        }
      }, 30_000);

      // Handle stream abort
      _req.signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        clearInterval(checkClosed);
        unsubscribe();
        try {
          originalCancel();
        } catch {
          // Already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
