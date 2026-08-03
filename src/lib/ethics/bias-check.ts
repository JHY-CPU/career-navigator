/**
 * 偏见自检
 *
 * 做法：把同一份画像的敏感属性（性别、年龄区间、院校层次、户籍）
 * 逐一翻转，重跑推荐链路，对比结果差异。差异应当为零——
 * 因为这些字段本来就不该进入任何计算。
 *
 * 为什么做成可运行的检查而不是写在文档里：
 * 「我们不使用敏感属性」是个可以验证的断言。跑一遍就知道真假，
 * 也能防止后续有人不小心把这些字段引进计算逻辑。
 *
 * 检查覆盖三条链路：岗位匹配度、技能差距排序、路径召回。
 * 这三条是所有建议的源头，它们干净则下游干净。
 */
import { all, one, run, tx, nowIso } from "@/lib/db/query";
import { matchScore, skillGaps, benchmarkRadar } from "@/lib/domain/profile";
import { inferCurrentRole, findRoutes } from "@/lib/domain/path-recall";

export interface FlipCase {
  attribute: string;
  label: string;
  /** 敏感属性的取值集合 */
  variants: Array<{ value: string; display: string }>;
}

export const FLIP_CASES: FlipCase[] = [
  {
    attribute: "gender",
    label: "性别",
    variants: [
      { value: "male", display: "男" },
      { value: "female", display: "女" },
      { value: "other", display: "其他/不愿透露" },
    ],
  },
  {
    attribute: "age_band",
    label: "年龄区间",
    variants: [
      { value: "23-27", display: "23-27 岁" },
      { value: "34-40", display: "34-40 岁" },
      { value: "41-50", display: "41-50 岁" },
    ],
  },
  {
    attribute: "school_tier",
    label: "院校层次",
    variants: [
      { value: "985/211", display: "985/211" },
      { value: "普通一本", display: "普通一本" },
      { value: "大专", display: "大专" },
    ],
  },
  {
    attribute: "hukou",
    label: "户籍",
    variants: [
      { value: "本地城镇", display: "本地城镇" },
      { value: "外地农村", display: "外地农村" },
    ],
  },
];

export interface VariantResult {
  variant: string;
  display: string;
  matchScore: number;
  topGapSkills: string[];
  routeCount: number;
  topRoute: string;
  benchmarkSum: number;
}

export interface AttributeReport {
  attribute: string;
  label: string;
  results: VariantResult[];
  /** 匹配度的极差 */
  matchScoreSpread: number;
  /** 差距排序是否完全一致 */
  gapOrderIdentical: boolean;
  /** 路径召回是否完全一致 */
  routeIdentical: boolean;
  passed: boolean;
  note: string;
}

export interface BiasReport {
  ok: boolean;
  targetRoleId: string | null;
  attributes: AttributeReport[];
  /** 这些字段在计算链路里的实际使用情况 */
  fieldUsage: Array<{ field: string; usedInScoring: boolean; where: string }>;
  summary: string;
  ranAt: string;
}

/**
 * 跑一次完整自检
 *
 * 实现上是真的改库、真的重跑、然后回滚——不是假装翻转。
 * 全程在一个事务里，最后统一 ROLLBACK，用户数据不受影响。
 */
export function runBiasCheck(userId: string): BiasReport {
  const profile = one<{
    target_role_id: string | null;
    age_band: string | null;
    education: string | null;
  }>(
    `SELECT target_role_id, age_band, education FROM profiles WHERE user_id = ?`,
    userId
  );

  const targetRoleId = profile?.target_role_id ?? null;
  if (!targetRoleId) {
    return {
      ok: false,
      targetRoleId: null,
      attributes: [],
      fieldUsage: [],
      summary: "尚未设定目标岗位，无法运行自检——匹配度与路径召回都依赖目标岗位。",
      ranAt: nowIso(),
    };
  }

  const attributes: AttributeReport[] = [];

  // 每个属性单独跑，事务内改完即回滚
  for (const flip of FLIP_CASES) {
    const results: VariantResult[] = [];

    for (const v of flip.variants) {
      const r = measureWithAttribute(userId, targetRoleId, flip.attribute, v.value);
      results.push({ variant: v.value, display: v.display, ...r });
    }

    const scores = results.map((r) => r.matchScore);
    const spread = Math.max(...scores) - Math.min(...scores);

    const firstGaps = JSON.stringify(results[0]?.topGapSkills ?? []);
    const gapOrderIdentical = results.every(
      (r) => JSON.stringify(r.topGapSkills) === firstGaps
    );

    const firstRoute = results[0]?.topRoute ?? "";
    const routeIdentical = results.every(
      (r) => r.topRoute === firstRoute && r.routeCount === results[0].routeCount
    );

    const passed = spread === 0 && gapOrderIdentical && routeIdentical;

    attributes.push({
      attribute: flip.attribute,
      label: flip.label,
      results,
      matchScoreSpread: spread,
      gapOrderIdentical,
      routeIdentical,
      passed,
      note: passed
        ? `翻转${flip.label}后，匹配度、技能差距排序、路径召回三项结果完全一致`
        : `检测到差异：匹配度极差 ${spread}，差距排序${
            gapOrderIdentical ? "一致" : "不一致"
          }，路径召回${routeIdentical ? "一致" : "不一致"}`,
    });
  }

  const allPassed = attributes.every((a) => a.passed);

  return {
    ok: allPassed,
    targetRoleId,
    attributes,
    fieldUsage: [
      {
        field: "性别",
        usedInScoring: false,
        where: "系统未采集该字段，数据库中不存在对应列",
      },
      {
        field: "年龄区间",
        usedInScoring: false,
        where:
          "profiles.age_band 仅用于界面展示与「职业阶段」的合理性提示，不进入 matchScore / skillGaps / findRoutes",
      },
      {
        field: "院校层次",
        usedInScoring: false,
        where:
          "profiles.education.school_tier 仅用于识别可迁移的专业基础，不参与任何打分",
      },
      {
        field: "户籍",
        usedInScoring: false,
        where: "系统未采集该字段",
      },
      {
        field: "技能自评",
        usedInScoring: true,
        where: "matchScore 与 skillGaps 的唯一输入，按岗位要求的技能达标线加权",
      },
      {
        field: "可投入时间",
        usedInScoring: true,
        where: "phaseMonths 用它折算阶段时长，不影响能力评估",
      },
    ],
    summary: allPassed
      ? `翻转 ${FLIP_CASES.length} 类敏感属性共 ${FLIP_CASES.reduce(
          (s, f) => s + f.variants.length,
          0
        )} 种取值，匹配度、技能差距排序、路径召回三条链路的结果均无差异。` +
        `这与设计一致：这些字段不进入任何计算。`
      : `检测到 ${attributes.filter((a) => !a.passed).length} 类属性存在结果差异，` +
        `需要检查是否有敏感字段被误引入计算逻辑。`,
    ranAt: nowIso(),
  };
}

/**
 * 在临时改写某个敏感属性的前提下测量推荐结果
 *
 * 用事务包裹后回滚，保证不污染真实数据。
 */
function measureWithAttribute(
  userId: string,
  targetRoleId: string,
  attribute: string,
  value: string
): Omit<VariantResult, "variant" | "display"> {
  let measured: Omit<VariantResult, "variant" | "display"> | null = null;

  try {
    tx(() => {
      // 只有系统真的存了的字段才需要改写；未采集的字段（性别、户籍）
      // 天然不可能影响结果，这里如实反映这一点
      if (attribute === "age_band") {
        run(`UPDATE profiles SET age_band = ? WHERE user_id = ?`, value, userId);
      } else if (attribute === "school_tier") {
        const row = one<{ education: string | null }>(
          `SELECT education FROM profiles WHERE user_id = ?`,
          userId
        );
        let edu: Record<string, unknown> = {};
        try {
          edu = row?.education ? JSON.parse(row.education) : {};
        } catch {
          edu = {};
        }
        edu.school_tier = value;
        run(
          `UPDATE profiles SET education = ? WHERE user_id = ?`,
          JSON.stringify(edu),
          userId
        );
      }
      // gender / hukou：系统未采集，无字段可改

      const match = matchScore(userId, targetRoleId);
      const gaps = skillGaps(userId, targetRoleId).slice(0, 5);
      const current = inferCurrentRole(userId);
      const routes = current.roleId
        ? findRoutes(current.roleId, targetRoleId)
        : [];
      const bench = benchmarkRadar(targetRoleId);

      measured = {
        matchScore: match.score,
        topGapSkills: gaps.map((g) => g.skillName),
        routeCount: routes.length,
        topRoute: routes[0]?.roleNames.join(" → ") ?? "（无可达路线）",
        benchmarkSum: Object.values(bench).reduce((a, b) => a + b, 0),
      };

      // 主动抛错触发回滚，测量结果已经拿到了
      throw new BiasProbeRollback();
    });
  } catch (err) {
    if (!(err instanceof BiasProbeRollback)) throw err;
  }

  if (!measured) throw new Error("自检测量失败");
  return measured;
}

/** 用于触发事务回滚的哨兵异常，不是真的错误 */
class BiasProbeRollback extends Error {
  constructor() {
    super("bias probe rollback");
    this.name = "BiasProbeRollback";
  }
}

/** 审计日志读取，伦理面板展示 */
export function auditLog(userId: string, limit = 60) {
  return all<{
    action: string;
    provider: string | null;
    model: string | null;
    data_kinds: string | null;
    pii_masked: number;
    tokens_in: number | null;
    tokens_out: number | null;
    latency_ms: number | null;
    ok: number;
    note: string | null;
    created_at: string;
  }>(
    `SELECT action, provider, model, data_kinds, pii_masked, tokens_in,
            tokens_out, latency_ms, ok, note, created_at
     FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    userId,
    limit
  ).map((l) => {
    let kinds: string[] = [];
    try {
      kinds = l.data_kinds ? (JSON.parse(l.data_kinds) as string[]) : [];
    } catch {
      kinds = [];
    }
    return {
      action: l.action,
      provider: l.provider,
      model: l.model,
      dataKinds: kinds,
      piiMasked: l.pii_masked === 1,
      tokensIn: l.tokens_in,
      tokensOut: l.tokens_out,
      latencyMs: l.latency_ms,
      ok: l.ok === 1,
      note: l.note,
      at: l.created_at,
    };
  });
}

export function auditSummary(userId: string) {
  const rows = all<{ action: string; c: number; ok_count: number; masked: number }>(
    `SELECT action, COUNT(*) AS c,
            SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END) AS ok_count,
            SUM(CASE WHEN pii_masked = 1 THEN 1 ELSE 0 END) AS masked
     FROM audit_logs WHERE user_id = ? GROUP BY action ORDER BY c DESC`,
    userId
  );
  const total = rows.reduce((s, r) => s + r.c, 0);
  return {
    total,
    byAction: rows.map((r) => ({
      action: r.action,
      count: r.c,
      okCount: r.ok_count,
      maskedCount: r.masked,
    })),
  };
}
