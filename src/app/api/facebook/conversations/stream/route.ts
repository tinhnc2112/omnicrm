import { NextRequest } from "next/server";
import { getPrisma } from "@/lib/prisma";

// Kenh day SSE: server giu ket noi voi trinh duyet dang mo Hop thu.
// Webhook Meta ghi tin vao Neon xong, vong kiem tra nhe o day (1 truy van
// lay moc updatedAt moi nhat, co index) phat hien thay doi trong ~1 giay
// va day su kien "change" xuong trinh duyet; giao dien tai ngay phan delta.
// Day la duong day xuong trinh duyet, thay cho poll 10 giay truoc day.
// Ket noi tu dong lai sau 55 giay (EventSource tu ket noi lai) de khong
// giu ham serverless qua lau; heartbeat giu duong truyen khong bi cat.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const CHECK_INTERVAL_MS = 1000;
const HEARTBEAT_MS = 15000;
const MAX_STREAM_MS = 55000;

async function latestMarker(): Promise<string> {
  const prisma = getPrisma();
  const row = await prisma.conversation.findFirst({
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: { id: true, updatedAt: true },
  });
  return row ? `${row.updatedAt.getTime()}:${row.id}` : "0:";
}

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();
  let closed = false;
  req.signal.addEventListener("abort", () => {
    closed = true;
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          closed = true;
        }
      };
      send("retry: 1000\n\n");
      let marker = "";
      try {
        marker = await latestMarker();
      } catch {
        marker = "";
      }
      send(`event: ready\ndata: ${JSON.stringify({ marker })}\n\n`);
      const startedAt = Date.now();
      let lastBeat = Date.now();
      while (!closed && Date.now() - startedAt < MAX_STREAM_MS) {
        await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS));
        if (closed) break;
        try {
          const next = await latestMarker();
          if (next && next !== marker) {
            marker = next;
            send(`event: change\ndata: ${JSON.stringify({ marker })}\n\n`);
            lastBeat = Date.now();
            continue;
          }
        } catch {
          // Loi DB tam thoi: giu ket noi, thu lai o vong sau.
        }
        if (Date.now() - lastBeat >= HEARTBEAT_MS) {
          send(": heartbeat\n\n");
          lastBeat = Date.now();
        }
      }
      try {
        controller.close();
      } catch {}
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
