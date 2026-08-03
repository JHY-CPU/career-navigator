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
    /**
     * 客户端断开后 controller.enqueue 会抛错。
     * 原来的写法有三重连锁问题：
     *   1. 循环里 enqueue 抛错 → 跳到 catch → catch 里的 send 又抛错
     *      → finally 里的 close 第三次抛错，最终变成未处理的拒绝
     *   2. 已生成的回复没有落库——用户消息在流开始前就存了，
     *      助手回复却丢了，历史里留下一条没有回答的用户消息，
     *      下一轮把这条悬空消息发给模型
     *   3. 断开后仍继续跑记忆提炼，白烧一次模型调用
     * 所以用 closed 标记短路所有写操作，并把落库移到 finally。
     */
    let closed = false;
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown): boolean => {
          if (closed) return false;
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
            );
            return true;
          } catch {
            // 客户端已断开，标记后不再尝试写入
            closed = true;
            return false;
          }
        };

        let full = "";
        let degraded = false;
        let saved = false;

        /** 保证助手回复只落库一次，且断开也要落 */
        const persist = () => {
          if (saved) return;
          saved = true;
          if (full.trim().length === 0) return;
          try {
            saveMessage(user.id, "assistant", full);
          } catch (e) {
            console.error("保存助手回复失败", e);
          }
        };

        try {
          send("meta", {
            emotion,
            emotionLabel: EMOTION_LABELS[emotion],
            isDecisionQuestion: isDecisionQuestion(message),
          });

          const iter = streamReply(user.id, message);

          while (true) {
            const { value, done } = await iter.next();
            if (done) {
              degraded = value.degraded;
              break;
            }
            full += value;
            // 客户端断开就停止拉取，避免继续消耗模型额度
            if (!send("delta", { text: value })) {
              await iter.return?.(undefined as never).catch(() => {});
              break;
            }
          }

          persist();

          // 断开后不再做记忆提炼：那是一次额外的模型调用，
          // 而且此时提炼结果也送不回前端
          let extracted: Array<{ kind: string; content: string }> = [];
          if (!closed) {
            try {
              extracted = await extractMemories(user.id, message, full);
            } catch {
              extracted = [];
            }
          }

          send("done", {
            degraded,
            newMemories: extracted,
            memories: closed ? [] : listMemories(user.id),
          });
        } catch (err) {
          // 出错前已生成的内容仍然要保留
          persist();
          send("error", {
            message: err instanceof Error ? err.message : "对话失败",
          });
        } finally {
          persist();
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // 已经关掉了，忽略
            }
          }
        }
      },

      /** 客户端主动断开时触发 */
      cancel() {
        closed = true;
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
