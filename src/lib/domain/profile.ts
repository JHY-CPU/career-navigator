/**
 * 画像计算：当前雷达、目标岗位基准、匹配度与差距
 *
 * 关键设计：基准线不是拍脑袋定的，而是从知识图谱里
 * 「目标岗位要求的技能达标分」按维度加权汇总出来的。
 * 这样「差距」有可追溯的来源，符合可解释性要求。
 */
import { all, one } from "@/lib/db/query";
import {
  DIMENSION_KEYS,
  emptyRadar,
  normalizeRadar,
  overallScore,
  type DimensionKey,
  type Radar,
} from "./dimensions";

/**
 * 取用户各维度最新评分
 *
 * 同时返回「哪些维度真的评过」。这个区分很重要：
 * 「没自评过」和「能力为零」是两件事，混在一起会让新用户的雷达图
 * 看起来像残废，综合分也被不该有的零分拉低。
 */
export function currentRadarDetailed(userId: string): {
  radar: Radar;
  assessed: DimensionKey[];
} {
  const rows = all<{ dimension: string; score: number }>(
    `SELECT sa.dimension, sa.score
     FROM skill_assessments sa
     INNER JOIN (
       SELECT dimension, MAX(created_at) AS mx
       FROM skill_assessments
       WHERE user_id = ? AND dimension NOT LIKE 'skill:%'
       GROUP BY dimension
     ) latest ON latest.dimension = sa.dimension AND latest.mx = sa.created_at
     WHERE sa.user_id = ? AND sa.dimension NOT LIKE 'skill:%'`,
    userId,
    userId
  );
  const map: Record<string, number> = {};
  const assessed: DimensionKey[] = [];
  for (const r of rows) {
    map[r.dimension] = r.score;
    if ((DIMENSION_KEYS as string[]).includes(r.dimension)) {
      assessed.push(r.dimension as DimensionKey);
    }
  }
  return { radar: normalizeRadar(map), assessed };
}

export function currentRadar(userId: string): Radar {
  return currentRadarDetailed(userId).radar;
}

/** 取用户技能级最新自评，键为 skill_id */
export function currentSkills(userId: string): Record<string, number> {
  const rows = all<{ dimension: string; score: number }>(
    `SELECT sa.dimension, sa.score
     FROM skill_assessments sa
     INNER JOIN (
       SELECT dimension, MAX(created_at) AS mx
       FROM skill_assessments
       WHERE user_id = ? AND dimension LIKE 'skill:%'
       GROUP BY dimension
     ) latest ON latest.dimension = sa.dimension AND latest.mx = sa.created_at
     WHERE sa.user_id = ? AND sa.dimension LIKE 'skill:%'`,
    userId,
    userId
  );
  const out: Record<string, number> = {};
  for (const r of rows) out[r.dimension.replace(/^skill:/, "")] = r.score;
  return out;
}

export interface RoleSkillRow {
  skill_id: string;
  skill_name: string;
  dimension: DimensionKey;
  weight: number;
  bar: number;
  half_life_months: number;
  demand_index: number;
  supply_index: number;
}

export function roleSkillRequirements(roleId: string): RoleSkillRow[] {
  return all<RoleSkillRow>(
    `SELECT rs.skill_id, s.name AS skill_name, s.dimension, rs.weight, rs.bar,
            s.half_life_months, s.demand_index, s.supply_index
     FROM role_skills rs
     JOIN skills s ON s.id = rs.skill_id
     WHERE rs.role_id = ?
     ORDER BY rs.weight DESC, rs.bar DESC`,
    roleId
  );
}

/** 由目标岗位的技能达标分，按权重汇总成维度基准雷达 */
export function benchmarkRadar(roleId: string): Radar {
  const reqs = roleSkillRequirements(roleId);
  const sums = Object.fromEntries(
    DIMENSION_KEYS.map((k) => [k, { w: 0, v: 0 }])
  ) as Record<DimensionKey, { w: number; v: number }>;

  for (const r of reqs) {
    const bucket = sums[r.dimension];
    if (!bucket) continue;
    bucket.w += r.weight;
    bucket.v += r.bar * r.weight;
  }

  const out = emptyRadar();
  for (const k of DIMENSION_KEYS) {
    const b = sums[k];
    // 目标岗位未涉及的维度不设要求，给一个基础期望值避免图形塌陷
    out[k] = b.w > 0 ? Math.round(b.v / b.w) : 50;
  }
  return out;
}

export interface SkillGap {
  skillId: string;
  skillName: string;
  dimension: DimensionKey;
  current: number;
  bar: number;
  gap: number;
  weight: number;
  /** 供需缺口，越大说明市场越缺这个技能 */
  marketGap: number;
  halfLifeMonths: number;
}

/** 技能级差距，按「重要度 × 差距」排序，决定学习优先级 */
export function skillGaps(userId: string, roleId: string): SkillGap[] {
  const skills = currentSkills(userId);
  const reqs = roleSkillRequirements(roleId);

  return reqs
    .map((r) => {
      const current = skills[r.skill_id] ?? 0;
      return {
        skillId: r.skill_id,
        skillName: r.skill_name,
        dimension: r.dimension,
        current,
        bar: r.bar,
        gap: Math.max(0, r.bar - current),
        weight: r.weight,
        marketGap: Math.round(r.demand_index - r.supply_index),
        halfLifeMonths: r.half_life_months,
      };
    })
    .sort((a, b) => b.gap * b.weight - a.gap * a.weight);
}

export interface MatchResult {
  score: number;
  /** 每一分从哪来，可解释性要求 */
  breakdown: Array<{
    skillId: string;
    skillName: string;
    contribution: number;
    achieved: number;
    weight: number;
  }>;
  metCount: number;
  totalCount: number;
}

/**
 * 岗位匹配度：按技能重要度加权的达标率
 * 刻意不引入学历、年龄、性别、院校层次等因素，避免算法偏见。
 */
export function matchScore(userId: string, roleId: string): MatchResult {
  const skills = currentSkills(userId);
  const reqs = roleSkillRequirements(roleId);
  if (reqs.length === 0) {
    return { score: 0, breakdown: [], metCount: 0, totalCount: 0 };
  }

  let weighted = 0;
  let totalWeight = 0;
  let met = 0;
  const breakdown: MatchResult["breakdown"] = [];

  for (const r of reqs) {
    const current = skills[r.skill_id] ?? 0;
    // 达标率上限 100%，超出不加分（避免单项刷分拉高整体）
    const achieved = Math.min(1, r.bar > 0 ? current / r.bar : 1);
    if (achieved >= 1) met++;
    weighted += achieved * r.weight;
    totalWeight += r.weight;
    breakdown.push({
      skillId: r.skill_id,
      skillName: r.skill_name,
      contribution: achieved * r.weight,
      achieved: Math.round(achieved * 100),
      weight: r.weight,
    });
  }

  breakdown.sort((a, b) => b.contribution - a.contribution);

  return {
    score: Math.round((weighted / totalWeight) * 100),
    breakdown,
    metCount: met,
    totalCount: reqs.length,
  };
}

export interface ProfileSummary {
  radar: Radar;
  /** 真正自评过的维度。未评过的在前端标为「未评估」而不是 0 分 */
  assessed: DimensionKey[];
  overall: number;
  targetRoleId: string | null;
  targetRoleName: string | null;
  benchmark: Radar | null;
  match: MatchResult | null;
  topGaps: SkillGap[];
  completeness: number;
}

export function profileSummary(userId: string): ProfileSummary {
  const { radar, assessed } = currentRadarDetailed(userId);
  const profile = one<{ target_role_id: string | null; completeness: number }>(
    `SELECT target_role_id, completeness FROM profiles WHERE user_id = ?`,
    userId
  );

  const targetRoleId = profile?.target_role_id ?? null;
  const role = targetRoleId
    ? one<{ name: string }>(`SELECT name FROM roles WHERE id = ?`, targetRoleId)
    : undefined;

  return {
    radar,
    assessed,
    // 综合分只在已评估的维度上计算，避免未评估维度以 0 分拉低结果
    overall: overallScore(radar, assessed),
    targetRoleId,
    targetRoleName: role?.name ?? null,
    benchmark: targetRoleId ? benchmarkRadar(targetRoleId) : null,
    match: targetRoleId ? matchScore(userId, targetRoleId) : null,
    topGaps: targetRoleId ? skillGaps(userId, targetRoleId).slice(0, 6) : [],
    completeness: profile?.completeness ?? 0,
  };
}
