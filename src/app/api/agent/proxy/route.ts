/**
 * 智能体代理：POST /api/agent/proxy
 *
 * 配了百宝箱就转发给平台智能体，没配就直连大模型。
 * 业务代码调这个端点，不需要知道背后是哪条链路——
 * 这样平台适配是一个开关，而不是一次重写。
 */
import { z } from "zod";
import { authedBody, authed } from "@/lib/api/handler";
import { requireConsent } from "@/lib/privacy/consent";
import { callTboxAgent, isTboxConfigured, tboxStatus } from "@/lib/platform/tbox";
import { auditedChat } from "@/lib/llm/audited";
import { mask, unmask, totalHits } from "@/lib/privacy/mask";
import { run, newId, nowIso } from "@/lib/db/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed(() => ({
  ok: true,
  tbox: tboxStatus(),
  activeRoute: isTboxConfigured() ? "百宝箱平台智能体" : "直连大模型",
}));

const BodySchema = z.object({
  message: z.string().min(1).max(4000),
  systemPrompt: z.string().max(4000).optional(),
});

export const POST = authedBody(BodySchema, async (input, user) => {
  requireConsent(user.id, "llm_processing");

  const messages = [
    ...(input.systemPrompt
      ? [{ role: "system" as const, content: input.systemPrompt }]
      : []),
    { role: "user" as const, content: input.message },
  ];

  if (!isTboxConfigured()) {
    // 未配置平台：直连大模型，走既有的脱敏 + 审计链路
    const res = await auditedChat(
      messages,
      { userId: user.id, action: "agent_proxy_direct", dataKinds: ["对话内容"] },
      { mockIntent: "companion_chat" }
    );
    return {
      ok: true,
      route: "direct",
      routeLabel: "直连大模型",
      content: res.content,
      provider: res.provider,
      degraded: res.degraded,
      latencyMs: res.latencyMs,
    };
  }

  // 走平台：同样要脱敏与审计，不能因为换了通道就绕过隐私管道。
  // 逐条脱敏并合并占位符映射表，回复用合并后的表还原。
  const maskMap: Record<string, string> = {};
  let piiHits = 0;
  const maskedMessages = messages.map((m) => {
    const r = mask(m.content);
    Object.assign(maskMap, r.map);
    piiHits += totalHits(r.hits);
    return { ...m, content: r.text };
  });

  const t0 = Date.now();

  try {
    const res = await callTboxAgent(maskedMessages);
    const content = unmask(res.content, maskMap);

    run(
      `INSERT INTO audit_logs
        (id, user_id, action, provider, model, data_kinds, pii_masked,
         latency_ms, ok, note, created_at)
       VALUES (?,?,?,?,?,?,?,?,1,?,?)`,
      newId("log"),
      user.id,
      "agent_proxy_tbox",
      res.provider,
      res.model,
      JSON.stringify(["对话内容"]),
      piiHits > 0 ? 1 : 0,
      Date.now() - t0,
      `经百宝箱平台智能体「${res.agentName}」`,
      nowIso()
    );

    return {
      ok: true,
      route: "tbox",
      routeLabel: `百宝箱平台智能体（${res.agentName}）`,
      content,
      provider: res.provider,
      degraded: false,
      latencyMs: res.latencyMs,
      piiMasked: piiHits,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "平台调用失败";
    run(
      `INSERT INTO audit_logs
        (id, user_id, action, provider, model, data_kinds, pii_masked,
         latency_ms, ok, note, created_at)
       VALUES (?,?,?,?,NULL,?,1,?,0,?,?)`,
      newId("log"),
      user.id,
      "agent_proxy_tbox",
      "tbox",
      JSON.stringify(["对话内容"]),
      Date.now() - t0,
      message.slice(0, 300),
      nowIso()
    );

    // 平台不可用时降级到直连，演示不中断
    const fallback = await auditedChat(
      messages,
      {
        userId: user.id,
        action: "agent_proxy_fallback",
        dataKinds: ["对话内容"],
      },
      { mockIntent: "companion_chat" }
    );
    return {
      ok: true,
      route: "fallback",
      routeLabel: "平台不可用，已降级为直连",
      content: fallback.content,
      provider: fallback.provider,
      degraded: true,
      platformError: message,
      latencyMs: fallback.latencyMs,
    };
  }
});
