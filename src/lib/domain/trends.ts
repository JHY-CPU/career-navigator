/**
 * 职业趋势分析
 *
 * 全部基于本地知识图谱计算，不依赖大模型——这样趋势数字是确定的、
 * 可复现的、能追溯到具体数据的。大模型只在解读环节参与（生成叙事），
 * 不参与数值计算。这个分工避免了「模型编数字」的风险。
 */
import { all, one } from "@/lib/db/query";
import type { DimensionKey } from "./dimensions";

export interface RoleTrend {
  id: string;
  name: string;
  family: string;
  level: number;
  summary: string;
  demandIndex: number;
  demandTrend: number;
  salaryP25: number | null;
  salaryP50: number | null;
  salaryP75: number | null;
  aiRisk: number;
  irreplaceability: number;
  sourceNote: string | null;
  /** 该岗位当前在样本库里的在招数量 */
  openings: number;
}

export function roleTrends(): RoleTrend[] {
  return all<{
    id: string;
    name: string;
    family: string;
    level: number;
    summary: string | null;
    demand_index: number;
    demand_trend: number;
    salary_p25: number | null;
    salary_p50: number | null;
    salary_p75: number | null;
    ai_risk: number;
    irreplaceability: number;
    source_note: string | null;
    openings: number;
  }>(
    `SELECT r.id, r.name, r.family, r.level, r.summary, r.demand_index,
            r.demand_trend, r.salary_p25, r.salary_p50, r.salary_p75,
            r.ai_risk, r.irreplaceability, r.source_note,
            (SELECT COUNT(*) FROM job_postings j WHERE j.role_id = r.id) AS openings
     FROM roles r
     ORDER BY r.demand_trend DESC, r.demand_index DESC`
  ).map((r) => ({
    id: r.id,
    name: r.name,
    family: r.family,
    level: r.level,
    summary: r.summary ?? "",
    demandIndex: r.demand_index,
    demandTrend: r.demand_trend,
    salaryP25: r.salary_p25,
    salaryP50: r.salary_p50,
    salaryP75: r.salary_p75,
    aiRisk: r.ai_risk,
    irreplaceability: r.irreplaceability,
    sourceNote: r.source_note,
    openings: r.openings,
  }));
}

export interface SkillTrend {
  id: string;
  name: string;
  category: string;
  dimension: DimensionKey;
  summary: string;
  demandIndex: number;
  supplyIndex: number;
  /** 供需缺口：需求减供给，正值越大越稀缺 */
  gap: number;
  halfLifeMonths: number;
  aiLeverage: number;
  /** 有多少岗位要求这个技能 */
  requiredBy: number;
}

export function skillTrends(): SkillTrend[] {
  return all<{
    id: string;
    name: string;
    category: string;
    dimension: string;
    summary: string | null;
    demand_index: number;
    supply_index: number;
    half_life_months: number;
    ai_leverage: number;
    required_by: number;
  }>(
    `SELECT s.id, s.name, s.category, s.dimension, s.summary,
            s.demand_index, s.supply_index, s.half_life_months, s.ai_leverage,
            (SELECT COUNT(*) FROM role_skills rs WHERE rs.skill_id = s.id) AS required_by
     FROM skills s
     ORDER BY (s.demand_index - s.supply_index) DESC`
  ).map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    dimension: s.dimension as DimensionKey,
    summary: s.summary ?? "",
    demandIndex: s.demand_index,
    supplyIndex: s.supply_index,
    gap: Math.round(s.demand_index - s.supply_index),
    halfLifeMonths: s.half_life_months,
    aiLeverage: s.ai_leverage,
    requiredBy: s.required_by,
  }));
}

/**
 * 技能半衰期预警
 *
 * 这是本系统对「终身学习」的具体化：半衰期短的技能会过时，
 * 用户上次评估这个技能过了多久，就该提醒复训了。
 */
export interface DecayWarning {
  skillId: string;
  skillName: string;
  halfLifeMonths: number;
  monthsSinceAssessed: number;
  /** 按半衰期折算的当前有效分 */
  score: number;
  decayedScore: number;
  urgency: "high" | "medium" | "low";
}

export function decayWarnings(userId: string): DecayWarning[] {
  const rows = all<{
    skill_id: string;
    skill_name: string;
    score: number;
    half_life_months: number;
    assessed_at: string;
  }>(
    `SELECT REPLACE(sa.dimension, 'skill:', '') AS skill_id,
            s.name AS skill_name, sa.score, s.half_life_months,
            sa.created_at AS assessed_at
     FROM skill_assessments sa
     JOIN skills s ON s.id = REPLACE(sa.dimension, 'skill:', '')
     INNER JOIN (
       SELECT dimension, MAX(created_at) AS mx FROM skill_assessments
       WHERE user_id = ? AND dimension LIKE 'skill:%' GROUP BY dimension
     ) latest ON latest.dimension = sa.dimension AND latest.mx = sa.created_at
     WHERE sa.user_id = ?`,
    userId,
    userId
  );

  const now = Date.now();
  const out: DecayWarning[] = [];

  for (const r of rows) {
    const months =
      (now - new Date(r.assessed_at).getTime()) / (30 * 86400_000);
    // 指数衰减：经过一个半衰期，有效分打对折
    const decayed = r.score * Math.pow(0.5, months / r.half_life_months);
    const ratio = months / r.half_life_months;
    if (ratio < 0.25) continue; // 还很新鲜，不预警

    out.push({
      skillId: r.skill_id,
      skillName: r.skill_name,
      halfLifeMonths: r.half_life_months,
      monthsSinceAssessed: Math.round(months * 10) / 10,
      score: r.score,
      decayedScore: Math.round(decayed),
      urgency: ratio >= 0.75 ? "high" : ratio >= 0.5 ? "medium" : "low",
    });
  }

  return out.sort((a, b) => b.score - b.decayedScore - (a.score - a.decayedScore));
}

/** 岗位族聚合，用于概览 */
export interface FamilyStat {
  family: string;
  roleCount: number;
  avgDemandTrend: number;
  avgAiRisk: number;
  avgIrreplaceability: number;
  openings: number;
}

export function familyStats(): FamilyStat[] {
  return all<{
    family: string;
    role_count: number;
    avg_trend: number;
    avg_risk: number;
    avg_irr: number;
    openings: number;
  }>(
    `SELECT r.family,
            COUNT(*) AS role_count,
            AVG(r.demand_trend) AS avg_trend,
            AVG(r.ai_risk) AS avg_risk,
            AVG(r.irreplaceability) AS avg_irr,
            (SELECT COUNT(*) FROM job_postings j
             JOIN roles r2 ON r2.id = j.role_id WHERE r2.family = r.family) AS openings
     FROM roles r GROUP BY r.family ORDER BY avg_trend DESC`
  ).map((f) => ({
    family: f.family,
    roleCount: f.role_count,
    avgDemandTrend: Math.round(f.avg_trend * 1000) / 1000,
    avgAiRisk: Math.round(f.avg_risk * 100) / 100,
    avgIrreplaceability: Math.round(f.avg_irr * 100) / 100,
    openings: f.openings,
  }));
}

/** 用户目标岗位的定位，用于在散点图上高亮 */
export function userPosition(userId: string): {
  roleId: string | null;
  roleName: string | null;
  aiRisk: number | null;
  irreplaceability: number | null;
} {
  const p = one<{ target_role_id: string | null }>(
    `SELECT target_role_id FROM profiles WHERE user_id = ?`,
    userId
  );
  if (!p?.target_role_id) {
    return { roleId: null, roleName: null, aiRisk: null, irreplaceability: null };
  }
  const r = one<{ name: string; ai_risk: number; irreplaceability: number }>(
    `SELECT name, ai_risk, irreplaceability FROM roles WHERE id = ?`,
    p.target_role_id
  );
  return {
    roleId: p.target_role_id,
    roleName: r?.name ?? null,
    aiRisk: r?.ai_risk ?? null,
    irreplaceability: r?.irreplaceability ?? null,
  };
}

export const DATA_DISCLAIMER =
  "以上数值为参赛团队参考公开行业报告与招聘平台岗位描述自行构造的模拟数据，" +
  "用于演示分析逻辑，不代表真实市场统计结论。";
