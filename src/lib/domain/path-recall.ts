/**
 * 路径召回：图谱侧
 *
 * 这是两段式生成的第一段。用图搜索找出「从当前位置到目标岗位」的
 * 可行路线，并施加硬约束：
 *   - 只走图谱里真实存在的转岗关系，不让模型编造晋升链
 *   - 技能前置依赖决定学习顺序（学 RAG 前得先会提示词工程）
 *   - 每周可投入时间决定总时长，不排出做不完的计划
 *
 * 第二段（大模型）只做个性化排序、叙事和措辞，不产出结构与数字。
 * 这个分工是「路径可信」的关键。
 */
import { all, one } from "@/lib/db/query";
import { currentSkills } from "./profile";

export interface RoleNode {
  id: string;
  name: string;
  family: string;
  level: number;
  demandTrend: number;
  aiRisk: number;
  irreplaceability: number;
  salaryP50: number | null;
}

export interface TransitionEdge {
  from: string;
  to: string;
  kind: "promote" | "lateral" | "pivot";
  difficulty: number;
  typicalMonths: number;
  note: string | null;
}

export interface RouteCandidate {
  /** 岗位 id 序列，含起点与终点 */
  roles: string[];
  roleNames: string[];
  edges: TransitionEdge[];
  totalMonths: number;
  avgDifficulty: number;
  /** 综合评分，越高越优先推荐 */
  score: number;
  /** 为什么推荐这条，供大模型写叙事时引用 */
  reasons: string[];
}

function loadRoles(): Map<string, RoleNode> {
  const rows = all<{
    id: string;
    name: string;
    family: string;
    level: number;
    demand_trend: number;
    ai_risk: number;
    irreplaceability: number;
    salary_p50: number | null;
  }>(
    `SELECT id, name, family, level, demand_trend, ai_risk,
            irreplaceability, salary_p50 FROM roles`
  );
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        name: r.name,
        family: r.family,
        level: r.level,
        demandTrend: r.demand_trend,
        aiRisk: r.ai_risk,
        irreplaceability: r.irreplaceability,
        salaryP50: r.salary_p50,
      },
    ])
  );
}

function loadEdges(): TransitionEdge[] {
  return all<{
    from_role_id: string;
    to_role_id: string;
    kind: string;
    difficulty: number;
    typical_months: number;
    note: string | null;
  }>(
    `SELECT from_role_id, to_role_id, kind, difficulty, typical_months, note
     FROM role_transitions`
  ).map((e) => ({
    from: e.from_role_id,
    to: e.to_role_id,
    kind: e.kind as TransitionEdge["kind"],
    difficulty: e.difficulty,
    typicalMonths: e.typical_months,
    note: e.note,
  }));
}

/**
 * 推断用户当前所处岗位
 *
 * 用户不一定填了当前岗位，所以按「技能匹配度最高的岗位」反推。
 * 这比让用户从 15 个岗位里选一个更省事，也更准——
 * 人对自己「实际处在什么水平」的判断经常偏乐观。
 */
export function inferCurrentRole(userId: string): {
  roleId: string | null;
  roleName: string | null;
  confidence: number;
  basis: string;
} {
  const skills = currentSkills(userId);
  if (Object.keys(skills).length === 0) {
    return {
      roleId: null,
      roleName: null,
      confidence: 0,
      basis: "还没有技能自评，无法推断当前位置",
    };
  }

  const reqs = all<{
    role_id: string;
    role_name: string;
    skill_id: string;
    weight: number;
    bar: number;
  }>(
    `SELECT rs.role_id, r.name AS role_name, rs.skill_id, rs.weight, rs.bar
     FROM role_skills rs JOIN roles r ON r.id = rs.role_id`
  );

  const byRole = new Map<
    string,
    { name: string; weighted: number; total: number }
  >();
  for (const q of reqs) {
    if (!byRole.has(q.role_id)) {
      byRole.set(q.role_id, { name: q.role_name, weighted: 0, total: 0 });
    }
    const b = byRole.get(q.role_id)!;
    const cur = skills[q.skill_id] ?? 0;
    b.weighted += Math.min(1, q.bar > 0 ? cur / q.bar : 1) * q.weight;
    b.total += q.weight;
  }

  let best: { id: string; name: string; ratio: number } | null = null;
  for (const [id, b] of byRole) {
    const ratio = b.total > 0 ? b.weighted / b.total : 0;
    if (!best || ratio > best.ratio) best = { id, name: b.name, ratio };
  }

  if (!best) {
    return { roleId: null, roleName: null, confidence: 0, basis: "图谱无岗位数据" };
  }

  return {
    roleId: best.id,
    roleName: best.name,
    confidence: Math.round(best.ratio * 100) / 100,
    basis: `按已有技能自评与各岗位要求的加权达标率反推，「${best.name}」最接近（${Math.round(
      best.ratio * 100
    )}%）`,
  };
}

/**
 * 找出从起点到终点的所有路线（限制跳数，避免组合爆炸）
 */
export function findRoutes(
  fromRoleId: string,
  toRoleId: string,
  maxHops = 3
): RouteCandidate[] {
  const roles = loadRoles();
  const edges = loadEdges();

  const outgoing = new Map<string, TransitionEdge[]>();
  for (const e of edges) {
    if (!outgoing.has(e.from)) outgoing.set(e.from, []);
    outgoing.get(e.from)!.push(e);
  }

  const results: RouteCandidate[] = [];

  const walk = (
    current: string,
    pathRoles: string[],
    pathEdges: TransitionEdge[]
  ) => {
    if (current === toRoleId && pathEdges.length > 0) {
      results.push(buildCandidate(pathRoles, pathEdges, roles));
      return;
    }
    if (pathEdges.length >= maxHops) return;

    for (const e of outgoing.get(current) ?? []) {
      if (pathRoles.includes(e.to)) continue; // 不走回头路
      walk(e.to, [...pathRoles, e.to], [...pathEdges, e]);
    }
  };

  walk(fromRoleId, [fromRoleId], []);

  // 起点即终点：给一条「原地深耕」的路线
  if (fromRoleId === toRoleId) {
    results.push({
      roles: [fromRoleId],
      roleNames: [roles.get(fromRoleId)?.name ?? fromRoleId],
      edges: [],
      totalMonths: 24,
      avgDifficulty: 0.3,
      score: 50,
      reasons: ["目标就是当前岗位，路径重点是在原岗位上把能力做深"],
    });
  }

  return results.sort((a, b) => b.score - a.score);
}

function buildCandidate(
  pathRoles: string[],
  pathEdges: TransitionEdge[],
  roles: Map<string, RoleNode>
): RouteCandidate {
  const totalMonths = pathEdges.reduce((s, e) => s + e.typicalMonths, 0);
  const avgDifficulty =
    pathEdges.reduce((s, e) => s + e.difficulty, 0) / pathEdges.length;

  const target = roles.get(pathRoles[pathRoles.length - 1]);
  const reasons: string[] = [];

  // 评分：短、易、终点岗位趋势好、不可替代性高
  let score = 100;
  score -= totalMonths * 0.8;
  score -= avgDifficulty * 30;
  if (target) {
    score += target.demandTrend * 60;
    score += target.irreplaceability * 20;
    score -= target.aiRisk * 15;
  }

  if (pathEdges.length === 1) {
    reasons.push("单跳直达，不需要中间过渡岗位");
  } else {
    reasons.push(
      `经 ${pathEdges.length - 1} 个过渡岗位，可以边做边补能力，风险比直接跳更低`
    );
  }
  if (avgDifficulty <= 0.4) reasons.push("路线整体难度偏低，能力重合度高");
  if (totalMonths <= 18) reasons.push(`总时长约 ${totalMonths} 个月，见效较快`);

  const pivots = pathEdges.filter((e) => e.kind === "pivot").length;
  if (pivots > 0) {
    reasons.push(`含 ${pivots} 次跨方向转型，需要系统性补齐新领域能力`);
  }

  for (const e of pathEdges) {
    if (e.note) reasons.push(e.note);
  }

  return {
    roles: pathRoles,
    roleNames: pathRoles.map((r) => roles.get(r)?.name ?? r),
    edges: pathEdges,
    totalMonths,
    avgDifficulty: Math.round(avgDifficulty * 100) / 100,
    score: Math.round(score),
    reasons,
  };
}

/**
 * 技能学习顺序：拓扑排序
 *
 * 前置依赖决定顺序——学 RAG 之前得先会提示词工程。
 * 这个约束由图谱保证，不交给模型判断。
 */
export interface OrderedSkill {
  skillId: string;
  skillName: string;
  dimension: string;
  current: number;
  bar: number;
  gap: number;
  weight: number;
  /** 第几层：同层可并行学 */
  tier: number;
  prereqs: string[];
  halfLifeMonths: number;
  estHours: number;
}

/**
 * @param achieved 前面阶段已经练到的水平 { skillId: score }。
 *   多阶段路径里同一技能可能被多个岗位要求，达标线还不一样。
 *   若每个阶段都从原始自评分算差距，会出两个毛病：
 *     1. 工时重复计算——48→60 在阶段1算过，阶段2从 48 起又算一遍
 *     2. 目标倒挂——阶段1 要求练到 72，阶段2 却要求 60，比前面还低
 *   传入 achieved 后，差距从「已达成水平」起算，达标线低于已达成的
 *   技能 gap 为 0，会被下面的 filter 直接剔除，不再出现在后续阶段。
 */
export function orderSkillsForRole(
  userId: string,
  roleId: string,
  achieved?: Record<string, number>
): OrderedSkill[] {
  const skills = { ...currentSkills(userId), ...(achieved ?? {}) };
  const reqs = all<{
    skill_id: string;
    skill_name: string;
    dimension: string;
    weight: number;
    bar: number;
    half_life_months: number;
  }>(
    `SELECT rs.skill_id, s.name AS skill_name, s.dimension, rs.weight, rs.bar,
            s.half_life_months
     FROM role_skills rs JOIN skills s ON s.id = rs.skill_id
     WHERE rs.role_id = ?`,
    roleId
  );

  const prereqMap = new Map<string, string[]>();
  for (const p of all<{ skill_id: string; prereq_id: string }>(
    `SELECT skill_id, prereq_id FROM skill_prereqs`
  )) {
    if (!prereqMap.has(p.skill_id)) prereqMap.set(p.skill_id, []);
    prereqMap.get(p.skill_id)!.push(p.prereq_id);
  }

  const inScope = new Set(reqs.map((r) => r.skill_id));

  // 分层：无未满足前置的先学
  const tiers = new Map<string, number>();
  const resolve = (id: string, seen = new Set<string>()): number => {
    if (tiers.has(id)) return tiers.get(id)!;
    if (seen.has(id)) return 0; // 环，兜底
    seen.add(id);
    const prereqs = (prereqMap.get(id) ?? []).filter((p) => inScope.has(p));
    const tier =
      prereqs.length === 0
        ? 0
        : Math.max(...prereqs.map((p) => resolve(p, seen))) + 1;
    tiers.set(id, tier);
    return tier;
  };

  const out: OrderedSkill[] = reqs.map((r) => {
    const current = skills[r.skill_id] ?? 0;
    const gap = Math.max(0, r.bar - current);
    return {
      skillId: r.skill_id,
      skillName: r.skill_name,
      dimension: r.dimension,
      current,
      bar: r.bar,
      gap,
      weight: r.weight,
      tier: resolve(r.skill_id),
      prereqs: (prereqMap.get(r.skill_id) ?? []).filter((p) => inScope.has(p)),
      halfLifeMonths: r.half_life_months,
      // 粗估工时：每 10 分差距约 4 小时投入
      estHours: Math.round((gap / 10) * 4 * 10) / 10,
    };
  });

  return out
    .filter((s) => s.gap > 0)
    .sort((a, b) => a.tier - b.tier || b.gap * b.weight - a.gap * a.weight);
}

/** 为技能推荐学习资源 */
export interface SkillResource {
  id: string;
  title: string;
  provider: string;
  kind: string;
  url: string;
  hours: number;
  level: string;
  isFree: boolean;
  isSimulated: boolean;
  fit: number;
}

export function resourcesForSkills(
  skillIds: string[],
  perSkill = 2
): Map<string, SkillResource[]> {
  const out = new Map<string, SkillResource[]>();
  if (skillIds.length === 0) return out;

  for (const skillId of skillIds) {
    const rows = all<{
      id: string;
      title: string;
      provider: string;
      kind: string;
      url: string | null;
      hours: number;
      level: string;
      is_free: number;
      is_simulated: number;
      fit: number;
    }>(
      `SELECT c.id, c.title, c.provider, c.kind, c.url, c.hours, c.level,
              c.is_free, c.is_simulated, sc.fit
       FROM skill_courses sc JOIN courses c ON c.id = sc.course_id
       WHERE sc.skill_id = ?
       ORDER BY sc.fit DESC, c.rating DESC LIMIT ?`,
      skillId,
      perSkill
    );
    out.set(
      skillId,
      rows.map((r) => ({
        id: r.id,
        title: r.title,
        provider: r.provider,
        kind: r.kind,
        url: r.url ?? "",
        hours: r.hours,
        level: r.level,
        isFree: r.is_free === 1,
        isSimulated: r.is_simulated === 1,
        fit: r.fit,
      }))
    );
  }
  return out;
}

/** 用户约束 */
export interface UserConstraints {
  weeklyHours: number;
  budgetYuan: number;
  relocate: boolean;
  note: string;
}

export function readConstraints(userId: string): UserConstraints {
  const row = one<{ constraints: string | null }>(
    `SELECT constraints FROM profiles WHERE user_id = ?`,
    userId
  );
  let parsed: Record<string, unknown> = {};
  try {
    parsed = row?.constraints ? JSON.parse(row.constraints) : {};
  } catch {
    parsed = {};
  }
  return {
    weeklyHours:
      typeof parsed.weekly_hours === "number" ? parsed.weekly_hours : 8,
    budgetYuan:
      typeof parsed.budget_yuan === "number" ? parsed.budget_yuan : 0,
    relocate: parsed.relocate === true,
    note: typeof parsed.note === "string" ? parsed.note : "",
  };
}
