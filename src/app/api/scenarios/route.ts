/**
 * 场景训练
 *   GET  /api/scenarios   场景列表 + 历史记录
 *   POST /api/scenarios   开局 / 提交一轮 / 评分 / 放弃
 */
import { z } from "zod";
import { authed, authedBody } from "@/lib/api/handler";
import { requireConsent } from "@/lib/privacy/consent";
import { SCENARIOS, getScenario } from "@/lib/domain/scenarios";
import {
  startRun,
  submitTurn,
  scoreRun,
  abandonRun,
  runHistory,
  getRunDetail,
} from "@/lib/domain/scenario-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed((user) => {
  const history = runHistory(user.id);

  return {
    ok: true,
    scenarios: SCENARIOS.map((s) => {
      const runs = history.filter((h) => h.scenarioKey === s.key);
      const scored = runs.filter((r) => r.status === "scored");
      return {
        key: s.key,
        title: s.title,
        icon: s.icon,
        tagline: s.tagline,
        why: s.why,
        difficulty: s.difficulty,
        maxTurns: s.maxTurns,
        briefing: s.briefing,
        objective: s.objective,
        counterpartRole: s.counterpartRole,
        dimensions: s.dimensions.map((d) => ({
          key: d.key,
          label: d.label,
          desc: d.desc,
          mapsTo: d.mapsTo,
        })),
        attempts: scored.length,
        bestScore:
          scored.length > 0
            ? Math.max(...scored.map((r) => r.avgScore ?? 0))
            : null,
        lastScore: scored[0]?.avgScore ?? null,
        activeRunId: runs.find((r) => r.status === "active")?.id ?? null,
      };
    }),
    history,
  };
});

const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), scenarioKey: z.string().min(1) }),
  z.object({
    action: z.literal("turn"),
    runId: z.string().min(1),
    message: z.string().min(1, "说点什么再发送").max(3000),
  }),
  z.object({ action: z.literal("score"), runId: z.string().min(1) }),
  z.object({ action: z.literal("abandon"), runId: z.string().min(1) }),
  z.object({ action: z.literal("detail"), runId: z.string().min(1) }),
]);

export const POST = authedBody(ActionSchema, async (input, user) => {
  if (input.action === "detail") {
    return { ok: true, state: getRunDetail(user.id, input.runId) };
  }

  if (input.action === "abandon") {
    abandonRun(user.id, input.runId);
    return { ok: true };
  }

  // 以下都要调模型
  requireConsent(user.id, "llm_processing");

  if (input.action === "start") {
    const scenario = getScenario(input.scenarioKey);
    if (!scenario) throw new Error("场景不存在");
    return { ok: true, state: startRun(user.id, input.scenarioKey) };
  }

  if (input.action === "turn") {
    const r = await submitTurn(user.id, input.runId, input.message);
    return {
      ok: true,
      state: r.state,
      shouldScore: r.shouldScore,
      degraded: r.degraded,
    };
  }

  // score
  const r = await scoreRun(user.id, input.runId);
  return { ok: true, ...r };
});
