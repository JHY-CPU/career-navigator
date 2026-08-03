/**
 * 简历结构化抽取：POST /api/profile/parse-resume  { text }
 *
 * 刻意不直接写库：抽取结果返回给前端，由用户逐项确认修改后
 * 再走 /api/profile 保存。模型可能抽错，不能替用户做决定。
 */
import { z } from "zod";
import { authed, authedBody } from "@/lib/api/handler";
import { requireConsent, hasConsent } from "@/lib/privacy/consent";
import { structured } from "@/lib/llm/structured";
import { auditedChat } from "@/lib/llm/audited";
import { all } from "@/lib/db/query";
import { STAGE_LABELS } from "@/lib/domain/onboarding";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  text: z.string().min(20, "简历内容太短，至少 20 字").max(20_000),
});

/** 模型输出的目标结构。字段全部可选，抽不到就留空，不要编造 */
const ExtractSchema = z.object({
  stage: z
    .enum(["student", "fresh_grad", "junior", "mid", "senior", "transition"])
    .optional(),
  city: z.string().max(30).optional(),
  education: z
    .object({
      degree: z.string().max(20).optional(),
      major: z.string().max(50).optional(),
      grad_year: z.number().int().min(1970).max(2040).optional(),
      school_tier: z.string().max(20).optional(),
    })
    .optional(),
  experience: z
    .array(
      z.object({
        org_type: z.string().max(30),
        role: z.string().max(40),
        months: z.number().int().min(0).max(600),
        highlights: z.array(z.string().max(200)).max(5).default([]),
      })
    )
    .max(8)
    .optional(),
  skills_mentioned: z.array(z.string().max(40)).max(30).optional(),
  target_hint: z.string().max(200).optional(),
  notes: z.string().max(400).optional(),
});

export const POST = authedBody(BodySchema, async ({ text }, user) => {
  // 简历要发给模型处理，必须有 llm_processing 授权
  requireConsent(user.id, "llm_processing");

  const skillCatalog = all<{ id: string; name: string }>(
    `SELECT id, name FROM skills ORDER BY name`
  );

  const system =
    `你是职业信息抽取助手。从用户提供的简历文本中抽取结构化信息。\n` +
    `严格要求：\n` +
    `1. 只抽取文本中明确出现的信息，抽不到的字段直接省略，绝对不要推测或编造。\n` +
    `2. stage 取值含义：${Object.entries(STAGE_LABELS)
      .map(([k, v]) => `${k}=${v}`)
      .join("，")}。\n` +
    `3. months 是该段经历的月数，需要你从起止时间推算。\n` +
    `4. org_type 只填机构类型（如「互联网公司」「国企」「高校实验室」），不要填具体公司名。\n` +
    `5. skills_mentioned 尽量对齐到这个技能清单里的名称：` +
    `${skillCatalog.map((s) => s.name).join("、")}。清单外的技能也可以填。\n` +
    `6. notes 用一到两句话客观描述这份简历的短板，不要评价这个人。\n` +
    `只输出 JSON 对象。`;

  const result = await structured(
    [
      { role: "system", content: system },
      { role: "user", content: text },
    ],
    ExtractSchema,
    {
      temperature: 0.2,
      mockIntent: "resume_parse",
      fallback: {},
    }
  );

  // 把模型给的技能名映射回图谱里的 skill_id，映射不上的单独列出
  const byName = new Map(
    skillCatalog.map((s) => [s.name.toLowerCase(), s.id])
  );
  const matched: Array<{ skillId: string; skillName: string }> = [];
  const unmatched: string[] = [];

  for (const raw of result.data.skills_mentioned ?? []) {
    const key = raw.trim().toLowerCase();
    const exact = byName.get(key);
    if (exact) {
      matched.push({ skillId: exact, skillName: raw.trim() });
      continue;
    }
    // 宽松匹配：技能名互相包含即认为命中
    const fuzzy = skillCatalog.find((s) => {
      const n = s.name.toLowerCase();
      return n.includes(key) || key.includes(n);
    });
    if (fuzzy) matched.push({ skillId: fuzzy.id, skillName: fuzzy.name });
    else unmatched.push(raw.trim());
  }

  return {
    ok: true,
    extracted: result.data,
    /** 命中图谱的技能，前端渲染成自评滑块的预选项 */
    matchedSkills: matched,
    /** 没命中的技能名，只做展示不入库 */
    unmatchedSkills: unmatched,
    meta: result.meta,
    notice:
      "以上是模型的抽取结果，可能有误。请逐项核对修改后再保存——系统不会替你直接写入。",
  };
});

/** 让前端能预检模型可用性，避免用户填完才发现不能用 */
export const GET = authed(async (user) => {
  const granted = hasConsent(user.id, "llm_processing");
  if (!granted) {
    return { ok: false, consentGranted: false, reason: "未授权大模型处理" };
  }
  const probe = await auditedChat(
    [{ role: "user", content: "回复 ok 两个字" }],
    { action: "resume_parse_probe", dataKinds: [] },
    { maxTokens: 8 }
  );
  return {
    ok: true,
    consentGranted: true,
    provider: probe.provider,
    degraded: probe.degraded,
  };
});
