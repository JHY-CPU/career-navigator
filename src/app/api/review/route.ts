/**
 * 成长轨迹与周复盘
 *   GET  /api/review   轨迹、里程碑、本周数据、历史复盘
 *   POST /api/review   生成本周复盘（要调模型）
 */
import { z } from "zod";
import { authed, authedBody } from "@/lib/api/handler";
import { requireConsent } from "@/lib/privacy/consent";
import {
  trajectory,
  milestones,
  weekStats,
  computeAdjustment,
  generateWeeklyReview,
  pastReviews,
} from "@/lib/domain/review";
import { DIMENSIONS } from "@/lib/domain/dimensions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed((user) => {
  const stats = weekStats(user.id);
  return {
    ok: true,
    dimensions: DIMENSIONS,
    trajectory: trajectory(user.id),
    milestones: milestones(user.id),
    thisWeek: stats,
    // 预判的调整动作，生成复盘前就能看到
    projectedAdjustment: computeAdjustment(stats),
    history: pastReviews(user.id),
  };
});

const BodySchema = z.object({
  weekStart: z.string().max(20).optional(),
});

export const POST = authedBody(BodySchema, async (input, user) => {
  requireConsent(user.id, "llm_processing");
  const review = await generateWeeklyReview(user.id, input.weekStart);
  return { ok: true, ...review, trajectory: trajectory(user.id) };
});
