/**
 * AI 伙伴对话
 *   GET  /api/companion   人格、历史、记忆、主动回访
 *   POST /api/companion   流式对话（SSE）/ 切人格 / 清历史
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/lib/db/migrate";
import { authed, errorResponse } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { requireConsent } from "@/lib/privacy/consent";
import {
  PERSONAS,
  MEMORY_KIND_LABELS,
  EMOTION_LABELS,
  listMemories,
  recentMessages,
  saveMessage,
  setPersona,
  clearMessages,
  emotionTrend,
  checkinMoodSignals,
  detectEmotion,
  isDecisionQuestion,
} from "@/lib/domain/companion";
import { streamReply, extractMemories, proactiveCheckIn } from "@/lib/domain/companion-chat";
import { one } from "@/lib/db/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed(async (user) => {
  const row = one<{ companion_persona: string }>(
    `SELECT companion_persona FROM users WHERE id = ?`,
    user.id
  );

  let proactive: Awaited<ReturnType<typeof proactiveCheckIn>> = null;
  // 主动回访要调模型，未授权就跳过
  try {
    requireConsent(user.id, "llm_processing");
    proactive = await proactiveCheckIn(user.id);
  } catch {
    proactive = null;
  }

  return {
    ok: true,
    persona: row?.companion_persona ?? "coach",
    personas: Object.values(PERSONAS).map((p) => ({
      key: p.key,
      name: p.name,
      icon: p.icon,
      tagline: p.tagline,
    })),
    messages: recentMessages(user.id, 40),
    memories: listMemories(user.id),
    memoryKindLabels: MEMORY_KIND_LABELS,
    emotionLabels: EMOTION_LABELS,
    emotionTrend: emotionTrend(user.id),
    moodSignals: checkinMoodSignals(user.id),
    proactive,
  };
});

const BodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("chat"),
    message: z.string().min(1, "说点什么再发送").max(3000),
  }),
  z.object({
    action: z.literal("set_persona"),
    persona: z.enum(["coach", "friend", "mentor"]),
  }),
  z.object({ action: z.literal("clear_history") }),
]);

export async function POST(request: Request) {
  try {
    ensureDb();
    const user = await requireUser();
    const raw = await request.json().catch(() => ({}));
    const input = BodySchema.parse(raw);

    if (input.action === "set_persona") {
      setPersona(user.id, input.persona);
      return NextResponse.json({
        ok: true,
        persona: input.persona,
        note: `已切换到「${PERSONAS[input.persona].name}」。风格变了，但记忆还在。`,
      });
    }

    if (input.action === "clear_history") {
      const n = clearMessages(user.id);
      return NextResponse.json({
        ok: true,
        cleared: n,
        note: "对话历史已清空，长期记忆保留。要删记忆请到记忆面板单独操作。",
      });
    }

    requireConsent(user.id, "llm_processing");

    const message = input.message;
    const emotion = detectEmotion(message);
    saveMessage(user.id, "user", message, emotion);

    // SSE 流式返回
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        };

        try {
          send("meta", {
            emotion,
            emotionLabel: EMOTION_LABELS[emotion],
            isDecisionQuestion: isDecisionQuestion(message),
          });

          const iter = streamReply(user.id, message);
          let full = "";
          let degraded = false;

          while (true) {
            const { value, done } = await iter.next();
            if (done) {
              degraded = value.degraded;
              break;
            }
            full += value;
            send("delta", { text: value });
          }

          saveMessage(user.id, "assistant", full);

          // 记忆提炼放在回复之后，不阻塞用户看到回复
          let extracted: Array<{ kind: string; content: string }> = [];
          try {
            extracted = await extractMemories(user.id, message, full);
          } catch {
            extracted = [];
          }

          send("done", {
            degraded,
            newMemories: extracted,
            memories: listMemories(user.id),
          });
        } catch (err) {
          send("error", {
            message: err instanceof Error ? err.message : "对话失败",
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        // 反代下禁用缓冲，否则流式会被攒成一坨再发
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
