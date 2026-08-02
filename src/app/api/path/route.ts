/**
 * 职业路径
 *   GET  /api/path   读当前激活路径 + 版本历史
 *   POST /api/path   生成新路径（自动成为新版本，旧版本保留）
 */
import { z } from "zod";
import { authed, authedBody } from "@/lib/api/handler";
import { requireConsent } from "@/lib/privacy/consent";
import {
  generatePath,
  readActivePath,
  pathVersions,
} from "@/lib/domain/path-generate";
import { inferCurrentRole, findRoutes } from "@/lib/domain/path-recall";
import { one, all } from "@/lib/db/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed((user) => {
  const path = readActivePath(user.id);
  const target = one<{ target_role_id: string | null }>(
    `SELECT target_role_id FROM profiles WHERE user_id = ?`,
    user.id
  );

  const roles = all<{ id: string; name: string; family: string }>(
    `SELECT id, name, family FROM roles ORDER BY family, level`
  );

  // 未生成过路径时，先给出图谱能召回的候选路线预览，
  // 让用户在点「生成」之前就能看到系统打算怎么规划
  const currentRole = inferCurrentRole(user.id);
  const preview =
    !path && target?.target_role_id && currentRole.roleId
      ? findRoutes(currentRole.roleId, target.target_role_id).slice(0, 3)
      : [];

  return {
    ok: true,
    path,
    versions: pathVersions(user.id),
    targetRoleId: target?.target_role_id ?? null,
    currentRole,
    preview,
    roles,
  };
});

const GenerateSchema = z.object({
  targetRoleId: z.string().min(1).optional(),
  horizonYears: z.number().int().min(1).max(5).optional(),
  changeReason: z.string().max(200).optional(),
});

export const POST = authedBody(GenerateSchema, async (input, user) => {
  requireConsent(user.id, "llm_processing");

  const target =
    input.targetRoleId ??
    one<{ target_role_id: string | null }>(
      `SELECT target_role_id FROM profiles WHERE user_id = ?`,
      user.id
    )?.target_role_id;

  if (!target) {
    throw new Error("请先在画像里设定目标岗位");
  }

  const result = await generatePath(user.id, {
    targetRoleId: target,
    horizonYears: input.horizonYears,
    changeReason: input.changeReason,
  });

  return { ok: true, ...result };
});
