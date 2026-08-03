/**
 * 路径生成：两段式
 *
 * 第一段（图谱，本文件上游 path-recall.ts）：确定结构与数字
 *   - 走哪些岗位、技能学习顺序、总时长、工时
 * 第二段（大模型，本文件）：只做叙事与个性化措辞
 *   - 阶段标题、目标描述、里程碑说法、任务验收标准的表述
 *
 * 为什么这么分：让模型产出数字和结构，它会编造不存在的晋升链、
 * 排出用户根本做不完的计划。让它只负责「怎么说」，就既个性化又可信。
 */
import { z } from "zod";
import { structured } from "@/lib/llm/structured";
import { run, tx, newId, nowIso, one, all } from "@/lib/db/query";
import {
  findRoutes,
  inferCurrentRole,
  orderSkillsForRole,
  resourcesForSkills,
  readConstraints,
  type RouteCandidate,
  type OrderedSkill,
} from "./path-recall";

// ── 模型只填这些字段，结构与数字全部来自图谱 ──────────────
const NarrativeSchema = z.object({
  title: z.string().min(4).max(60),
  narrative: z.string().min(30).max(800),
  phases: z
    .array(
      z.object({
        seq: z.number().int().min(1),
        title: z.string().min(2).max(40),
        goal: z.string().min(10).max(300),
        milestones: z
          .array(
            z.object({
              title: z.string().min(4).max(80),
              metric: z.string().min(2).max(120),
            })
          )
          .min(1)
          .max(3),
      })
    )
    .min(1)
    .max(5),
});

export interface PhasePlan {
  seq: number;
  startMonth: number;
  endMonth: number;
  targetRoleId: string | null;
  targetRoleName: string | null;
  skills: OrderedSkill[];
  totalHours: number;
}

/**
 * 阶段时长的唯一计算口径
 *
 * 必须只有这一个实现：生成路径和跳过单元后重算都走它。
 * 之前两处各写一套公式，导致跳过一个单元就把 12 个月的阶段
 * 压缩成 3 个月——同一个量算出两种结果。
 *
 * 三个约束：
 *   1. 学完需要的工时（按可投入时间折算）
 *   2. 不短于图谱给的典型转岗耗时的六成——能力养成有客观下限，
 *      不是把课刷完就等于胜任
 *   3. 不长于典型耗时的 1.5 倍，避免排出遥不可及的计划
 */
export function phaseMonths(
  hours: number,
  weeklyHours: number,
  typicalMonths: number | null
): number {
  const byHours = Math.ceil(hours / Math.max(1, weeklyHours * 4.3));
  if (typicalMonths === null) return Math.max(1, byHours);
  const floor = Math.ceil(typicalMonths * 0.6);
  const ceiling = Math.ceil(typicalMonths * 1.5);
  return Math.max(floor, Math.min(ceiling, Math.max(1, byHours)));
}

/**
 * 按时间和技能层级把路线切成阶段
 *
 * 切分依据：每个转岗节点是一个天然的阶段边界；
 * 若某段过长（超 15 个月），按技能层级再切一刀。
 */
function planPhases(
  route: RouteCandidate,
  userId: string,
  weeklyHours: number
): PhasePlan[] {
  const phases: PhasePlan[] = [];
  let cursor = 0;
  let seq = 1;

  // 逐阶段累积「已练到的水平」，传给下一阶段做差距计算的起点。
  // 不这样做会出现工时重复计算和后阶段目标低于前阶段的倒挂。
  const achieved: Record<string, number> = {};

  // 每个转岗边对应一个阶段
  for (const edge of route.edges) {
    const skills = orderSkillsForRole(userId, edge.to, achieved);
    const hours = skills.reduce((s, k) => s + k.estHours, 0);
    const months = phaseMonths(hours, weeklyHours, edge.typicalMonths);

    // 本阶段结束时，这些技能就练到各自的达标线了
    for (const s of skills) {
      achieved[s.skillId] = Math.max(achieved[s.skillId] ?? 0, s.bar);
    }

    const roleName = one<{ name: string }>(
      `SELECT name FROM roles WHERE id = ?`,
      edge.to
    )?.name;

    phases.push({
      seq: seq++,
      startMonth: cursor,
      endMonth: cursor + months,
      targetRoleId: edge.to,
      targetRoleName: roleName ?? null,
      skills,
      totalHours: Math.round(hours),
    });
    cursor += months;
  }

  // 原地深耕（起点=终点）：按技能层级切两段
  if (route.edges.length === 0) {
    const skills = orderSkillsForRole(userId, route.roles[0]);
    const maxTier = Math.max(0, ...skills.map((s) => s.tier));
    const mid = Math.floor(maxTier / 2);
    const first = skills.filter((s) => s.tier <= mid);
    const second = skills.filter((s) => s.tier > mid);
    const roleName = one<{ name: string }>(
      `SELECT name FROM roles WHERE id = ?`,
      route.roles[0]
    )?.name;

    for (const group of [first, second].filter((g) => g.length > 0)) {
      const hours = group.reduce((s, k) => s + k.estHours, 0);
      // 原地深耕没有转岗边可参考，用 12 个月作为典型基准
      const months = Math.max(6, phaseMonths(hours, weeklyHours, 12));
      phases.push({
        seq: seq++,
        startMonth: cursor,
        endMonth: cursor + months,
        targetRoleId: route.roles[0],
        targetRoleName: roleName ?? null,
        skills: group,
        totalHours: Math.round(hours),
      });
      cursor += months;
    }
  }

  return phases;
}

export interface GenerateResult {
  pathId: string;
  version: number;
  title: string;
  narrative: string;
  horizonYears: number;
  route: RouteCandidate;
  alternatives: RouteCandidate[];
  phases: Array<
    PhasePlan & {
      title: string;
      goal: string;
      milestones: Array<{ title: string; metric: string }>;
      unitIds: string[];
    }
  >;
  rationale: {
    profileFields: string[];
    graphFacts: string[];
    constraints: string[];
    routeReasons: string[];
  };
  meta: {
    provider: string;
    degraded: boolean;
    repaired: boolean;
    usedFallback: boolean;
  };
  currentRole: ReturnType<typeof inferCurrentRole>;
}

export async function generatePath(
  userId: string,
  opts: { targetRoleId: string; horizonYears?: number; changeReason?: string }
): Promise<GenerateResult> {
  const constraints = readConstraints(userId);
  const currentRole = inferCurrentRole(userId);
  const fromRoleId = currentRole.roleId ?? opts.targetRoleId;

  const routes = findRoutes(fromRoleId, opts.targetRoleId);
  if (routes.length === 0) {
    // 图谱里没有可达路线：退化成「直接补齐目标岗位技能」
    routes.push({
      roles: [opts.targetRoleId],
      roleNames: [
        one<{ name: string }>(
          `SELECT name FROM roles WHERE id = ?`,
          opts.targetRoleId
        )?.name ?? opts.targetRoleId,
      ],
      edges: [],
      totalMonths: 24,
      avgDifficulty: 0.5,
      score: 40,
      reasons: [
        "图谱中没有从当前位置到目标岗位的既有转岗路线，因此按「直接补齐目标岗位技能要求」规划",
      ],
    });
  }

  const best = routes[0];
  const phases = planPhases(best, userId, constraints.weeklyHours);

  /**
   * 阶段为空就不该返回成功
   *
   * 实测目标岗位 id 不存在时，这里会产出 0 个阶段，
   * 而接口仍返回 ok:true 加一个标题——用户看到「生成成功」
   * 却拿到一份没有任何内容的路径，也不知道该去修什么。
   * 明确报错并说明可能原因，比给一份空壳好。
   */
  if (phases.length === 0) {
    const roleExists = one<{ id: string }>(
      `SELECT id FROM roles WHERE id = ?`,
      opts.targetRoleId
    );
    throw new Error(
      roleExists
        ? "无法为该目标岗位生成阶段：你的技能自评已覆盖该岗位的全部要求，" +
          "没有需要补齐的差距。可以换一个更高层级的目标岗位再试。"
        : `目标岗位「${opts.targetRoleId}」不存在，请重新选择目标岗位。`
    );
  }
  const horizonYears =
    opts.horizonYears ??
    Math.max(3, Math.min(5, Math.ceil((phases.at(-1)?.endMonth ?? 24) / 12)));

  // ── 构造给模型的事实包 ──────────────────────────────────
  const profile = one<{
    stage: string | null;
    city: string | null;
    target_note: string | null;
    experience: string | null;
  }>(
    `SELECT stage, city, target_note, experience FROM profiles WHERE user_id = ?`,
    userId
  );

  const factPack = {
    当前位置: currentRole.roleName ?? "未知",
    位置推断依据: currentRole.basis,
    目标岗位: best.roleNames.at(-1),
    路线: best.roleNames.join(" → "),
    每周可投入小时: constraints.weeklyHours,
    学习预算: `${constraints.budgetYuan} 元/月`,
    其他约束: constraints.note || "无",
    用户自述: profile?.target_note || "无",
    阶段划分: phases.map((p) => ({
      序号: p.seq,
      时间: `第 ${p.startMonth}-${p.endMonth} 个月`,
      目标岗位: p.targetRoleName,
      预估投入: `${p.totalHours} 小时`,
      要补的技能: p.skills
        .slice(0, 6)
        .map((s) => `${s.skillName}（当前 ${s.current} → 需达 ${s.bar}）`),
    })),
    推荐这条路线的原因: best.reasons,
  };

  const system =
    `你是资深职业发展顾问。下面给你一份已经由知识图谱算好的职业路径骨架，\n` +
    `你的任务是为它写标题、整体叙事和每个阶段的标题、目标、里程碑。\n\n` +
    `严格约束：\n` +
    `1. 阶段数量、时间范围、要补的技能已经定好，你不能增删或改动，只写文字。\n` +
    `2. phases 数组必须恰好 ${phases.length} 个，seq 依次为 ${phases
      .map((p) => p.seq)
      .join("、")}。\n` +
    `3. 里程碑的 metric 必须是可量化、可判定完成的（如「上线且有 50 名真实用户」），\n` +
    `   不能写「掌握」「熟悉」这类无法判定的说法。\n` +
    `4. 叙事要结合用户自述的顾虑，说人话，不要励志口号和空话。\n` +
    `5. 不要编造任何图谱里没给的岗位名、公司名、薪资数字。\n` +
    `只输出 JSON。`;

  const result = await structured(
    [
      { role: "system", content: system },
      {
        role: "user",
        content: `路径骨架：\n${JSON.stringify(factPack, null, 2)}`,
      },
    ],
    NarrativeSchema,
    {
      temperature: 0.7,
      mockIntent: "career_path",
      fallback: {
        title: `${currentRole.roleName ?? "当前岗位"} → ${best.roleNames.at(-1)}`,
        narrative:
          `基于你的技能自评与目标岗位要求，规划出这条路线：${best.roleNames.join(
            " → "
          )}。` +
          `按每周 ${constraints.weeklyHours} 小时投入，预计 ${
            phases.at(-1)?.endMonth ?? 24
          } 个月完成。`,
        phases: phases.map((p) => ({
          seq: p.seq,
          title: `第 ${p.seq} 阶段：${p.targetRoleName ?? "能力补齐"}`,
          goal: `补齐 ${p.skills.length} 项技能差距，达到「${p.targetRoleName}」的岗位要求`,
          milestones: [
            {
              title: `完成本阶段核心技能达标`,
              metric: `${p.skills
                .slice(0, 3)
                .map((s) => s.skillName)
                .join("、")}均达到岗位基准分`,
            },
          ],
        })),
      },
    }
  );

  // 模型可能给的阶段数不对，按 seq 对齐，缺的用兜底文案
  const narrByseq = new Map(result.data.phases.map((p) => [p.seq, p]));

  return tx(() => {
    const ts = nowIso();

    // 旧版本置为非激活，保留历史
    const prev = one<{ version: number }>(
      `SELECT MAX(version) AS version FROM career_paths WHERE user_id = ?`,
      userId
    );
    const version = (prev?.version ?? 0) + 1;
    const prevActive = one<{ id: string }>(
      `SELECT id FROM career_paths WHERE user_id = ? AND is_active = 1`,
      userId
    );
    run(`UPDATE career_paths SET is_active = 0 WHERE user_id = ?`, userId);

    const rationale = {
      profileFields: [
        `职业阶段：${profile?.stage ?? "未填"}`,
        `城市：${profile?.city ?? "未填"}`,
        `技能自评：${orderSkillsForRole(userId, opts.targetRoleId).length} 项存在差距`,
        currentRole.basis,
      ],
      graphFacts: best.edges.map(
        (e) =>
          `转岗关系「${e.kind}」难度 ${e.difficulty}，典型耗时 ${e.typicalMonths} 个月${
            e.note ? `：${e.note}` : ""
          }`
      ),
      constraints: [
        `每周可投入 ${constraints.weeklyHours} 小时`,
        `学习预算 ${constraints.budgetYuan} 元/月`,
        constraints.note ? `其他：${constraints.note}` : "无其他约束",
      ],
      routeReasons: best.reasons,
    };

    const pathId = newId("path");
    run(
      `INSERT INTO career_paths
        (id, user_id, version, is_active, title, target_role_id, horizon_years,
         narrative, rationale, parent_id, change_reason, created_at, updated_at)
       VALUES (?,?,?,1,?,?,?,?,?,?,?,?,?)`,
      pathId,
      userId,
      version,
      result.data.title,
      opts.targetRoleId,
      horizonYears,
      result.data.narrative,
      JSON.stringify(rationale),
      prevActive?.id ?? null,
      opts.changeReason ?? null,
      ts,
      ts
    );

    const outPhases: GenerateResult["phases"] = [];

    for (const p of phases) {
      const narr = narrByseq.get(p.seq);
      const title = narr?.title ?? `第 ${p.seq} 阶段`;
      const goal =
        narr?.goal ??
        `补齐 ${p.skills.length} 项技能差距，达到「${p.targetRoleName}」要求`;
      const milestones = narr?.milestones ?? [
        {
          title: "本阶段核心技能达标",
          metric: p.skills
            .slice(0, 3)
            .map((s) => s.skillName)
            .join("、"),
        },
      ];

      const phaseId = newId("ph");
      run(
        `INSERT INTO path_phases
          (id, path_id, seq, title, start_month, end_month, goal,
           target_role_id, milestones, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        phaseId,
        pathId,
        p.seq,
        title,
        p.startMonth,
        p.endMonth,
        goal,
        p.targetRoleId,
        JSON.stringify(milestones),
        ts
      );

      // 学习单元：一个技能一个单元，挂上推荐资源
      const skillIds = p.skills.map((s) => s.skillId);
      const resources = resourcesForSkills(skillIds, 2);
      const unitIds: string[] = [];

      let unitSeq = 1;
      for (const s of p.skills) {
        const res = (resources.get(s.skillId) ?? []).filter(
          // 预算为 0 时只给免费资源
          (r) => constraints.budgetYuan > 0 || r.isFree
        );
        const unitId = newId("u");
        run(
          `INSERT INTO learning_units
            (id, phase_id, seq, title, skill_id, objective, est_hours,
             resources, status, created_at)
           VALUES (?,?,?,?,?,?,?,?,'pending',?)`,
          unitId,
          phaseId,
          unitSeq++,
          s.skillName,
          s.skillId,
          `把「${s.skillName}」从当前 ${s.current} 分提到岗位要求的 ${s.bar} 分`,
          s.estHours,
          JSON.stringify(
            res.map((r) => ({
              kind: r.kind,
              title: r.title,
              url: r.url,
              provider: r.provider,
              hours: r.hours,
              isFree: r.isFree,
              isSimulated: r.isSimulated,
            }))
          ),
          ts
        );
        unitIds.push(unitId);
      }

      outPhases.push({ ...p, title, goal, milestones, unitIds });
    }

    return {
      pathId,
      version,
      title: result.data.title,
      narrative: result.data.narrative,
      horizonYears,
      route: best,
      alternatives: routes.slice(1, 4),
      phases: outPhases,
      rationale,
      meta: {
        provider: result.meta.provider,
        degraded: result.meta.degraded,
        repaired: result.meta.repaired,
        usedFallback: result.meta.usedFallback,
      },
      currentRole,
    };
  });
}

/** 读当前激活路径的完整结构 */
export function readActivePath(userId: string) {
  const path = one<{
    id: string;
    version: number;
    title: string;
    target_role_id: string | null;
    horizon_years: number;
    narrative: string | null;
    rationale: string | null;
    change_reason: string | null;
    created_at: string;
  }>(
    `SELECT id, version, title, target_role_id, horizon_years, narrative,
            rationale, change_reason, created_at
     FROM career_paths WHERE user_id = ? AND is_active = 1`,
    userId
  );
  if (!path) return null;

  const phases = all<{
    id: string;
    seq: number;
    title: string;
    start_month: number;
    end_month: number;
    goal: string;
    target_role_id: string | null;
    milestones: string | null;
  }>(
    `SELECT id, seq, title, start_month, end_month, goal, target_role_id, milestones
     FROM path_phases WHERE path_id = ? ORDER BY seq`,
    path.id
  );

  const units = all<{
    id: string;
    phase_id: string;
    seq: number;
    title: string;
    skill_id: string | null;
    objective: string;
    est_hours: number;
    resources: string | null;
    status: string;
  }>(
    `SELECT u.id, u.phase_id, u.seq, u.title, u.skill_id, u.objective,
            u.est_hours, u.resources, u.status
     FROM learning_units u
     JOIN path_phases p ON p.id = u.phase_id
     WHERE p.path_id = ? ORDER BY p.seq, u.seq`,
    path.id
  );

  const parse = <T>(raw: string | null, fb: T): T => {
    if (!raw) return fb;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fb;
    }
  };

  return {
    id: path.id,
    version: path.version,
    title: path.title,
    targetRoleId: path.target_role_id,
    horizonYears: path.horizon_years,
    narrative: path.narrative ?? "",
    rationale: parse<Record<string, string[]>>(path.rationale, {}),
    changeReason: path.change_reason,
    createdAt: path.created_at,
    phases: phases.map((ph) => ({
      id: ph.id,
      seq: ph.seq,
      title: ph.title,
      startMonth: ph.start_month,
      endMonth: ph.end_month,
      goal: ph.goal,
      targetRoleId: ph.target_role_id,
      milestones: parse<Array<{ title: string; metric: string }>>(
        ph.milestones,
        []
      ),
      units: units
        .filter((u) => u.phase_id === ph.id)
        .map((u) => ({
          id: u.id,
          seq: u.seq,
          title: u.title,
          skillId: u.skill_id,
          objective: u.objective,
          estHours: u.est_hours,
          status: u.status,
          resources: parse<
            Array<{
              kind: string;
              title: string;
              url: string;
              provider: string;
              hours: number;
              isFree: boolean;
              isSimulated: boolean;
            }>
          >(u.resources, []),
        })),
    })),
  };
}

/** 版本历史 */
export function pathVersions(userId: string) {
  return all<{
    id: string;
    version: number;
    title: string;
    is_active: number;
    change_reason: string | null;
    created_at: string;
  }>(
    `SELECT id, version, title, is_active, change_reason, created_at
     FROM career_paths WHERE user_id = ? ORDER BY version DESC`,
    userId
  ).map((v) => ({
    id: v.id,
    version: v.version,
    title: v.title,
    isActive: v.is_active === 1,
    changeReason: v.change_reason,
    createdAt: v.created_at,
  }));
}
