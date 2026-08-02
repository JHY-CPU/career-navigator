/**
 * 带审计与脱敏的模型调用入口
 *
 * 全系统所有模型调用都必须走这里，不允许直接 import chat()。
 * 这样才能保证「脱敏 → 调用 → 还原 → 留痕」这条链路无法被绕过，
 * 伦理面板上的数据也才是可信的。
 */
import { chat, streamChat, llmStatus } from "./index";
import type { ChatMessage, ChatOptions, ChatResult } from "./types";
import { mask, unmask, totalHits, type KnownPii } from "@/lib/privacy/mask";
import { run, newId, nowIso } from "@/lib/db/query";

export interface AuditContext {
  userId?: string;
  /** 业务动作名，用于审计日志区分来源 */
  action: string;
  /** 本次传出了哪几类数据，明示给用户 */
  dataKinds: string[];
  /** 用户档案里的已知敏感值 */
  knownPii?: KnownPii;
}

function logCall(
  ctx: AuditContext,
  res: { provider: string; model: string; latencyMs: number; usage: ChatResult["usage"] },
  piiHitCount: number,
  ok: boolean,
  note?: string
) {
  try {
    run(
      `INSERT INTO audit_logs
        (id, user_id, action, provider, model, data_kinds, pii_masked,
         tokens_in, tokens_out, latency_ms, ok, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("log"),
      ctx.userId ?? null,
      ctx.action,
      res.provider,
      res.model,
      JSON.stringify(ctx.dataKinds),
      piiHitCount > 0 ? 1 : 0,
      res.usage.promptTokens ?? null,
      res.usage.completionTokens ?? null,
      res.latencyMs,
      ok ? 1 : 0,
      note ?? null,
      nowIso()
    );
  } catch {
    // 审计写失败不应阻断业务
  }
}

/** 对消息数组整体脱敏，返回还原映射 */
function maskMessages(
  messages: ChatMessage[],
  knownPii?: KnownPii
): { masked: ChatMessage[]; map: Record<string, string>; hitCount: number } {
  const map: Record<string, string> = {};
  let hitCount = 0;
  const masked = messages.map((m) => {
    // system prompt 是我们自己写的，不含用户 PII，跳过以省开销
    if (m.role === "system") return m;
    const r = mask(m.content, knownPii);
    Object.assign(map, r.map);
    hitCount += totalHits(r.hits);
    return { ...m, content: r.text };
  });
  return { masked, map, hitCount };
}

/** 非流式：脱敏调用 + 还原 + 留痕 */
export async function auditedChat(
  messages: ChatMessage[],
  ctx: AuditContext,
  opts?: ChatOptions
): Promise<ChatResult> {
  const { masked, map, hitCount } = maskMessages(messages, ctx.knownPii);
  try {
    const res = await chat(masked, opts);
    logCall(ctx, res, hitCount, true, res.degraded ? "降级模式" : undefined);
    return { ...res, content: unmask(res.content, map) };
  } catch (err) {
    const note = err instanceof Error ? err.message.slice(0, 200) : "未知错误";
    const st = llmStatus();
    logCall(
      ctx,
      { provider: st.provider, model: st.model, latencyMs: 0, usage: {} },
      hitCount,
      false,
      note
    );
    throw err;
  }
}

/**
 * 流式：逐段还原后 yield
 *
 * 注意占位符可能被切在两个 chunk 之间，所以维护一个尾部缓冲，
 * 只有确认不可能构成占位符的部分才 yield 出去。
 */
export async function* auditedStream(
  messages: ChatMessage[],
  ctx: AuditContext,
  opts?: ChatOptions
): AsyncGenerator<string, ChatResult, void> {
  const { masked, map, hitCount } = maskMessages(messages, ctx.knownPii);
  const hasTokens = Object.keys(map).length > 0;
  const iter = streamChat(masked, opts);

  let pending = "";
  let final: ChatResult | undefined;

  try {
    while (true) {
      const { value, done } = await iter.next();
      if (done) {
        final = value;
        break;
      }
      if (!hasTokens) {
        yield value;
        continue;
      }
      pending += value;
      // 保留最后一个未闭合 [ 之后的内容，等下一个 chunk
      const lastOpen = pending.lastIndexOf("[");
      const safeUntil =
        lastOpen === -1 || pending.includes("]", lastOpen)
          ? pending.length
          : lastOpen;
      if (safeUntil > 0) {
        yield unmask(pending.slice(0, safeUntil), map);
        pending = pending.slice(safeUntil);
      }
    }
    if (pending) yield unmask(pending, map);

    const res = final!;
    logCall(ctx, res, hitCount, true, res.degraded ? "降级模式" : undefined);
    return { ...res, content: unmask(res.content, map) };
  } catch (err) {
    const note = err instanceof Error ? err.message.slice(0, 200) : "未知错误";
    const st = llmStatus();
    logCall(
      ctx,
      { provider: st.provider, model: st.model, latencyMs: 0, usage: {} },
      hitCount,
      false,
      note
    );
    throw err;
  }
}
