/**
 * 大模型层自检：GET /api/health/llm
 *
 * 验证脱敏往返、JSON 抽取容错、结构化校验、降级兜底、审计留痕是否都正常。
 * 不消耗真实模型额度时也能跑（走 Mock），因此可作为常规回归检查。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { llmStatus } from "@/lib/llm";
import { auditedChat } from "@/lib/llm/audited";
import { structured, extractJson } from "@/lib/llm/structured";
import { mask, unmask, totalHits } from "@/lib/privacy/mask";
import { ensureDb } from "@/lib/db/migrate";
import { all } from "@/lib/db/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RadarSchema = z.object({
  radar: z.record(z.string(), z.number()),
  rationale: z.string().optional(),
});

export async function GET() {
  ensureDb();
  const checks: Record<string, unknown> = {};

  // 1) 脱敏往返
  const raw =
    "我叫李文博，手机 13812345678，邮箱 liwb@example.com，身份证 11010119990307123X。";
  const masked = mask(raw, { name: "李文博", phone: "13812345678" });
  checks.pii = {
    原文含敏感信息: true,
    脱敏后文本: masked.text,
    命中类型数: Object.keys(masked.hits).length,
    命中总次数: totalHits(masked.hits),
    还原一致: unmask(masked.text, masked.map) === raw,
    脱敏后不含原手机号: !masked.text.includes("13812345678"),
    脱敏后不含原姓名: !masked.text.includes("李文博"),
  };

  // 2) JSON 抽取容错：围栏 + 前后废话
  const dirty = '好的，这是结果：\n```json\n{"radar":{"hard_skill":62}}\n```\n希望有帮助';
  checks.jsonExtract = {
    脏数据可解析: JSON.stringify(extractJson(dirty)) === '{"radar":{"hard_skill":62}}',
  };

  // 3) 结构化输出 + Zod 校验（走当前 provider，无 Key 则自动降级）
  const s = await structured(
    [
      { role: "system", content: "你是职业能力评估助手，只输出 JSON。" },
      {
        role: "user",
        content:
          "请为一名应届前端求职者生成能力雷达图评分，字段为 radar（各维度 0-100）与 rationale。",
      },
    ],
    RadarSchema,
    { fallback: { radar: { hard_skill: 0 }, rationale: "兜底值" } }
  );
  checks.structured = {
    维度数: Object.keys(s.data.radar).length,
    provider: s.meta.provider,
    降级: s.meta.degraded,
    触发修复重试: s.meta.repaired,
    用了兜底值: s.meta.usedFallback,
  };

  // 4) 审计调用 + 留痕
  const before = all<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_logs`)[0].c;
  const res = await auditedChat(
    [{ role: "user", content: "我叫李文博，请帮我分析职业趋势。" }],
    {
      action: "health_check",
      dataKinds: ["测试文本"],
      knownPii: { name: "李文博" },
    }
  );
  const after = all<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_logs`)[0].c;
  const lastLog = all<{ action: string; pii_masked: number; provider: string }>(
    `SELECT action, pii_masked, provider FROM audit_logs ORDER BY created_at DESC LIMIT 1`
  )[0];

  checks.audited = {
    有返回内容: res.content.length > 0,
    返回片段: res.content.slice(0, 60),
    审计日志新增: after - before === 1,
    日志标记已脱敏: lastLog?.pii_masked === 1,
    日志provider: lastLog?.provider,
  };

  // 只对「断言项」判定成败。像「降级」「触发修复重试」这类是信息项，
  // 无 Key 时降级为 true 属正常，不能算失败。
  const assertions: Record<string, boolean> = {
    脱敏往返一致: unmask(masked.text, masked.map) === raw,
    脱敏后不含原手机号: !masked.text.includes("13812345678"),
    脱敏后不含原姓名: !masked.text.includes("李文博"),
    脱敏命中四类PII: Object.keys(masked.hits).length === 4,
    脏JSON可解析:
      JSON.stringify(extractJson(dirty)) === '{"radar":{"hard_skill":62}}',
    结构化校验通过: !s.meta.usedFallback,
    结构化有维度数据: Object.keys(s.data.radar).length > 0,
    调用有返回: res.content.length > 0,
    审计日志已写入: after - before === 1,
    日志标记已脱敏: lastLog?.pii_masked === 1,
  };

  const failed = Object.entries(assertions)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  const ok = failed.length === 0;

  return NextResponse.json(
    { ok, failed, status: llmStatus(), assertions, checks },
    { status: ok ? 200 : 500 }
  );
}
