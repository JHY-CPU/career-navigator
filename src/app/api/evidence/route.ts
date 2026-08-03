/**
 * 成长证据链
 *   GET  /api/evidence   列表、按维度汇总、待补证据的任务
 *   POST /api/evidence   新增 / 修改 / 删除 / 追问引导
 */
import { z } from "zod";
import { authed, authedBody } from "@/lib/api/handler";
import { requireConsent } from "@/lib/privacy/consent";
import {
  EVIDENCE_KINDS,
  listEvidence,
  createEvidence,
  updateEvidence,
  deleteEvidence,
  evidenceByDimension,
  evidenceStats,
  tasksAwaitingEvidence,
  skillsWithEvidenceCount,
} from "@/lib/domain/evidence";
import { probeQuestions } from "@/lib/domain/evidence-probe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed((user) => ({
  ok: true,
  kinds: Object.values(EVIDENCE_KINDS),
  items: listEvidence(user.id),
  byDimension: evidenceByDimension(user.id),
  stats: evidenceStats(user.id),
  awaitingEvidence: tasksAwaitingEvidence(user.id),
  skills: skillsWithEvidenceCount(user.id),
}));

const KindSchema = z.enum([
  "project",
  "decision",
  "fix",
  "share",
  "cert",
  "setback",
]);

/** 日期可空，但给了就必须是真实的 YYYY-MM-DD */
const DateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00`);
    if (Number.isNaN(d.getTime())) return false;
    const back = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
    return back === v;
  }, "日期不存在");

const LinkSchema = z.object({
  targetType: z.enum(["task", "unit", "scenario_run"]),
  targetId: z.string().min(1),
});

const BodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    title: z.string().min(2, "标题至少 2 个字").max(100),
    kind: KindSchema,
    artifact: z.string().min(10, "产出物描述至少 10 个字").max(2000),
    artifactUrl: z.string().max(500).optional(),
    judgment: z.string().max(2000).optional(),
    setback: z.string().max(2000).optional(),
    outcome: z.string().max(500).optional(),
    strength: z.number().int().min(1).max(5).optional(),
    happenedAt: DateSchema.optional(),
    skillIds: z.array(z.string().max(40)).max(12).optional(),
    links: z.array(LinkSchema).max(10).optional(),
  }),
  z.object({
    action: z.literal("update"),
    id: z.string().min(1),
    title: z.string().min(2).max(100).optional(),
    kind: KindSchema.optional(),
    artifact: z.string().min(10).max(2000).optional(),
    artifactUrl: z.string().max(500).optional(),
    judgment: z.string().max(2000).optional(),
    setback: z.string().max(2000).optional(),
    outcome: z.string().max(500).optional(),
    strength: z.number().int().min(1).max(5).optional(),
    happenedAt: DateSchema.optional(),
    skillIds: z.array(z.string().max(40)).max(12).optional(),
  }),
  z.object({ action: z.literal("delete"), id: z.string().min(1) }),
  z.object({
    action: z.literal("probe"),
    kind: KindSchema,
    draft: z.string().min(1).max(3000),
  }),
]);

export const POST = authedBody(BodySchema, async (input, user) => {
  if (input.action === "create") {
    requireConsent(user.id, "profile");
    const id = createEvidence(user.id, input);
    return {
      ok: true,
      id,
      items: listEvidence(user.id),
      stats: evidenceStats(user.id),
      byDimension: evidenceByDimension(user.id),
    };
  }

  if (input.action === "update") {
    requireConsent(user.id, "profile");
    const { id, ...patch } = input;
    updateEvidence(user.id, id, patch);
    return {
      ok: true,
      items: listEvidence(user.id),
      stats: evidenceStats(user.id),
      byDimension: evidenceByDimension(user.id),
    };
  }

  if (input.action === "delete") {
    deleteEvidence(user.id, input.id);
    return {
      ok: true,
      items: listEvidence(user.id),
      stats: evidenceStats(user.id),
      byDimension: evidenceByDimension(user.id),
    };
  }

  // probe：只追问，不代写
  requireConsent(user.id, "llm_processing");
  const r = await probeQuestions(user.id, input.kind, input.draft);
  return { ok: true, ...r };
});
