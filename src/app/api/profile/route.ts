/**
 * 画像读写
 *   GET  /api/profile   读取完整画像（表单回填）
 *   POST /api/profile   分步保存（局部更新）
 */
import { authed, authedBody } from "@/lib/api/handler";
import { ProfilePatchSchema } from "@/lib/domain/onboarding";
import { readProfile, saveProfilePatch } from "@/lib/domain/profile-write";
import { requireConsent } from "@/lib/privacy/consent";
import { all } from "@/lib/db/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed(async (user) => {
  const profile = readProfile(user.id);

  // 一并返回可选岗位与技能清单，前端不用再多请求一次
  const roles = all<{
    id: string;
    name: string;
    family: string;
    level: number;
    demand_trend: number;
    ai_risk: number;
  }>(
    `SELECT id, name, family, level, demand_trend, ai_risk
     FROM roles ORDER BY family, level, name`
  );

  const skills = all<{
    id: string;
    name: string;
    category: string;
    dimension: string;
    summary: string;
  }>(`SELECT id, name, category, dimension, summary FROM skills ORDER BY dimension, name`);

  return { ok: true, profile, roles, skills };
});

export const POST = authedBody(ProfilePatchSchema, async (patch, user) => {
  // 存储画像本身需要 profile 授权
  requireConsent(user.id, "profile");
  const result = saveProfilePatch(user.id, patch);
  return { ok: true, ...result };
});
