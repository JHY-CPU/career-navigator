/**
 * 成长轨迹与周复盘
 *
 * 数值全部本地算，大模型只负责把数字讲成人话。
 * 难度自适应的调整动作也在本地决定——「下周少排 30%」这种事
 * 不能让模型随口说，它得和周计划生成器用的是同一套规则。
 */
import { z } from "zod";
import { structured } from "@/lib/llm/structured";
import { all, one, run, newId, nowIso, parseJson } from "@/lib/db/query";
import {
  DIMENSION_KEYS,
  DIMENSION_MAP,
  normalizeRadar,
  overallScore,
  type DimensionKey,
  type Radar,
} from "./dimensions";
import { profileSummary } from "./profile";
import { ADAPT_THRESHOLDS, mondayOf } from "./pacing";
import { snapshotProfile } from "./profile-write";

// ── 成长轨迹 ────────────────────────────────────────────────
export interface TrajectoryPoint {
  label: string;
  radar: Radar;
  overall: number;
  matchScore: number | null;
  createdAt: string;
}

export function trajectory(userId: string): {
  points: TrajectoryPoint[];
  deltas: Array<{ dimension: DimensionKey; label: string; from: number; to: number; delta: number }>;
  matchCurve: Array<{ at: string; score: number }>;
} {
  const snaps = all<{
    label: string;
    radar: string;
    match_score: number | null;
    created_at: string;
  }>(
    `SELECT label, radar, match_score, created_at FROM profile_snapshots
     WHERE user_id = ? ORDER BY created_at ASC LIMIT 40`,
    userId
  );

  const points: TrajectoryPoint[] = snaps.map((s) => {
    const radar = normalizeRadar(parseJson<Record<string, number>>(s.radar, {}));
    return {
      label: s.label,
      radar,
      overall: overallScore(radar),
      matchScore: s.match_score,
      createdAt: s.created_at,
    };
  });

  // 当前状态作为最后一个点，这样即使没主动存快照也能看到变化
  const current = profileSummary(userId);
  points.push({
    label: "当前",
    radar: current.radar,
    overall: current.overall,
    matchScore: current.match?.score ?? null,
    createdAt: nowIso(),
  });

  const deltas: ReturnType<typeof trajectory>["deltas"] = [];
  if (points.length >= 2) {
    const first = points[0];
    const last = points[points.length - 1];
    for (const k of DIMENSION_KEYS) {
      const delta = last.radar[k] - first.radar[k];
      if (delta === 0) continue;
      deltas.push({
        dimension: k,
        label: DIMENSION_MAP[k].label,
        from: first.radar[k],
        to: last.radar[k],
        delta,
      });
    }
    deltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  }

  return {
    points,
    deltas,
    matchCurve: points
      .filter((p) => p.matchScore !== null)
      .map((p) => ({ at: p.createdAt, score: p.matchScore! })),
  };
}

/** 里程碑时间线：已完成的学习单元与场景训练 */
export interface Milestone {
  kind: "unit" | "scenario" | "snapshot" | "path";
  title: string;
  detail: string;
  at: string;
}

export function milestones(userId: string): Milestone[] {
  const out: Milestone[] = [];

  for (const u of all<{ title: string; phase_title: string; updated: string }>(
    `SELECT u.title, p.title AS phase_title, c.updated_at AS updated
     FROM learning_units u
     JOIN path_phases p ON p.id = u.phase_id
     JOIN career_paths c ON c.id = p.path_id
     WHERE c.user_id = ? AND u.status = 'done'
     ORDER BY c.updated_at DESC LIMIT 20`,
    userId
  )) {
    out.push({
      kind: "unit",
      title: `完成学习单元「${u.title}」`,
      detail: `所属阶段：${u.phase_title}`,
      at: u.updated,
    });
  }

  for (const r of all<{ scenario_key: string; scores: string | null; updated_at: string }>(
    `SELECT scenario_key, scores, updated_at FROM scenario_runs
     WHERE user_id = ? AND status = 'scored' ORDER BY updated_at DESC LIMIT 20`,
    userId
  )) {
    const scores = parseJson<Record<string, number>>(r.scores, {});
    const values = Object.values(scores);
    const avg =
      values.length > 0
        ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
        : 0;
    out.push({
      kind: "scenario",
      title: `完成场景训练`,
      detail: `${r.scenario_key} · 均分 ${avg}`,
      at: r.updated_at,
    });
  }

  for (const p of all<{ version: number; title: string; created_at: string }>(
    `SELECT version, title, created_at FROM career_paths
     WHERE user_id = ? ORDER BY created_at DESC LIMIT 10`,
    userId
  )) {
    out.push({
      kind: "path",
      title: `生成职业路径 v${p.version}`,
      detail: p.title,
      at: p.created_at,
    });
  }

  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 25);
}

// ── 周复盘 ──────────────────────────────────────────────────
export interface WeekStats {
  weekStart: string;
  weekEnd: string;
  tasksTotal: number;
  tasksDone: number;
  completion: number;
  estHours: number;
  actualHours: number;
  checkinDays: number;
  checkinMinutes: number;
  scenarioRuns: number;
  unitsCompleted: number;
  moodCounts: Record<string, number>;
}

export function weekStats(userId: string, weekStart?: string): WeekStats {
  const start = weekStart ?? mondayOf();
  const endDate = new Date(start);
  endDate.setDate(endDate.getDate() + 7);
  const end = endDate.toISOString().slice(0, 10);

  const tasks = all<{
    status: string;
    est_hours: number;
    actual_hours: number | null;
  }>(
    `SELECT status, est_hours, actual_hours FROM tasks
     WHERE user_id = ? AND due_date >= ? AND due_date < ?`,
    userId,
    start,
    end
  );

  const done = tasks.filter((t) => t.status === "done");

  const checkins = all<{ minutes: number; mood: string | null }>(
    `SELECT minutes, mood FROM checkins
     WHERE user_id = ? AND date >= ? AND date < ?`,
    userId,
    start,
    end
  );

  const moodCounts: Record<string, number> = {};
  for (const c of checkins) {
    if (c.mood) moodCounts[c.mood] = (moodCounts[c.mood] ?? 0) + 1;
  }

  const runs =
    one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM scenario_runs
       WHERE user_id = ? AND status = 'scored'
         AND date(updated_at) >= ? AND date(updated_at) < ?`,
      userId,
      start,
      end
    )?.c ?? 0;

  const units =
    one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM learning_units u
       JOIN path_phases p ON p.id = u.phase_id
       JOIN career_paths c ON c.id = p.path_id
       WHERE c.user_id = ? AND u.status = 'done'`,
      userId
    )?.c ?? 0;

  return {
    weekStart: start,
    weekEnd: end,
    tasksTotal: tasks.length,
    tasksDone: done.length,
    completion: tasks.length > 0 ? done.length / tasks.length : 0,
    estHours: Math.round(tasks.reduce((s, t) => s + t.est_hours, 0) * 10) / 10,
    actualHours:
      Math.round(
        done.reduce((s, t) => s + (t.actual_hours ?? t.est_hours), 0) * 10
      ) / 10,
    checkinDays: checkins.length,
    checkinMinutes: checkins.reduce((s, c) => s + c.minutes, 0),
    scenarioRuns: runs,
    unitsCompleted: units,
    moodCounts,
  };
}

export interface Adjustment {
  kind: "load_down" | "load_up" | "keep" | "estimate_up" | "estimate_down";
  label: string;
  reason: string;
  /** 下周的容量系数 */
  capacityFactor: number;
}

/**
 * 难度自适应
 *
 * 阈值来自 pacing.ts，与周计划生成器共用同一套定义——
 * 否则复盘说「下周降载 30%」而实际排出来没降。
 */
export function computeAdjustment(stats: WeekStats): Adjustment {
  if (stats.tasksTotal < ADAPT_THRESHOLDS.minSampleSize) {
    return {
      kind: "keep",
      label: "维持当前节奏",
      reason: `本周任务数 ${stats.tasksTotal} 个，样本太少不足以判断，先不调整`,
      capacityFactor: 1,
    };
  }

  if (stats.completion < ADAPT_THRESHOLDS.lowCompletion) {
    return {
      kind: "load_down",
      label: `下周降载到 ${ADAPT_THRESHOLDS.downFactor * 100}%`,
      reason:
        `本周完成率 ${Math.round(stats.completion * 100)}%，低于 ${
          ADAPT_THRESHOLDS.lowCompletion * 100
        }%。` +
        `连续完不成会打击信心，先把节奏调到能稳定完成再加量——` +
        `目标是形成惯性，不是证明你能扛多少`,
      capacityFactor: ADAPT_THRESHOLDS.downFactor,
    };
  }

  if (stats.completion >= ADAPT_THRESHOLDS.highCompletion) {
    return {
      kind: "load_up",
      label: `下周加码 ${Math.round((ADAPT_THRESHOLDS.upFactor - 1) * 100)}%`,
      reason: `本周完成率 ${Math.round(
        stats.completion * 100
      )}%，说明当前负荷偏轻，可以加一点`,
      capacityFactor: ADAPT_THRESHOLDS.upFactor,
    };
  }

  // 工时预估偏差也值得反馈
  if (stats.tasksDone >= 3 && stats.actualHours > stats.estHours * 1.4) {
    return {
      kind: "estimate_up",
      label: "上调工时预估",
      reason: `实际用了 ${stats.actualHours} 小时，预估只有 ${stats.estHours} 小时。预估偏乐观，后续同类任务会上调`,
      capacityFactor: 1,
    };
  }

  return {
    kind: "keep",
    label: "维持当前节奏",
    reason: `完成率 ${Math.round(stats.completion * 100)}%，节奏合适`,
    capacityFactor: 1,
  };
}

const ReviewSchema = z.object({
  summary: z.string().min(30).max(600),
  highlight: z.string().max(200),
  concern: z.string().max(200),
});

export async function generateWeeklyReview(
  userId: string,
  weekStart?: string
): Promise<{
  stats: WeekStats;
  adjustment: Adjustment;
  summary: string;
  highlight: string;
  concern: string;
  skillDelta: Record<string, number>;
  degraded: boolean;
}> {
  const stats = weekStats(userId, weekStart);
  const adjustment = computeAdjustment(stats);
  const traj = trajectory(userId);

  const skillDelta: Record<string, number> = {};
  for (const d of traj.deltas.slice(0, 5)) {
    skillDelta[d.dimension] = d.delta;
  }

  const factPack = {
    本周任务: `${stats.tasksDone}/${stats.tasksTotal} 完成（${Math.round(
      stats.completion * 100
    )}%）`,
    投入工时: `预估 ${stats.estHours}h，实际 ${stats.actualHours}h`,
    打卡: `${stats.checkinDays} 天，共 ${Math.round(stats.checkinMinutes / 60 * 10) / 10} 小时`,
    场景训练: `${stats.scenarioRuns} 次`,
    情绪分布: stats.moodCounts,
    能力变化: traj.deltas
      .slice(0, 5)
      .map((d) => `${d.label} ${d.from}→${d.to}`),
    系统决定的调整: adjustment.label,
    调整原因: adjustment.reason,
  };

  const system =
    `你是职业成长教练，要为用户写一份周复盘。\n\n` +
    `硬性要求：\n` +
    `1. 数据已经算好，你只负责讲成人话，不要重新计算或编造数字。\n` +
    `2. summary 里要具体引用给你的数字，不要写「有所进步」这类空话。\n` +
    `3. highlight 写这周最值得肯定的一件具体事。\n` +
    `4. concern 写最值得注意的一个问题，要指出具体现象而非泛泛而谈。\n` +
    `   如果这周确实没什么问题，就写值得留意的趋势。\n` +
    `5. 完成率低时不要指责，说明原因假设并给出可执行的调整。\n` +
    `6. 不要在 summary 里重复「系统决定的调整」的原话，那会单独展示。\n` +
    `7. 语气平实，不用感叹号，不喊口号。\n` +
    `只输出 JSON。`;

  const result = await structured(
    [
      { role: "system", content: system },
      { role: "user", content: JSON.stringify(factPack, null, 2) },
    ],
    ReviewSchema,
    {
      temperature: 0.7,
      mockIntent: "week_review",
      fallback: {
        summary:
          `本周完成 ${stats.tasksDone}/${stats.tasksTotal} 个任务，` +
          `打卡 ${stats.checkinDays} 天，实际投入 ${stats.actualHours} 小时。` +
          `降级模式下无法生成详细复盘。`,
        highlight:
          stats.checkinDays > 0 ? `坚持打卡 ${stats.checkinDays} 天` : "—",
        concern:
          stats.completion < 0.5 ? "任务完成率偏低，建议下周降低负荷" : "—",
      },
    }
  );

  // 落库，同时存一份画像快照供轨迹对比
  const ts = nowIso();
  run(
    `INSERT INTO weekly_reviews
      (id, user_id, week_start, completion, hours, skill_delta, summary,
       adjustments, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(user_id, week_start) DO UPDATE SET
       completion = excluded.completion,
       hours = excluded.hours,
       skill_delta = excluded.skill_delta,
       summary = excluded.summary,
       adjustments = excluded.adjustments`,
    newId("wr"),
    userId,
    stats.weekStart,
    stats.completion,
    stats.actualHours,
    JSON.stringify(skillDelta),
    result.data.summary,
    JSON.stringify(adjustment),
    ts
  );

  snapshotProfile(userId, `第 ${stats.weekStart} 周复盘`);

  return {
    stats,
    adjustment,
    summary: result.data.summary,
    highlight: result.data.highlight,
    concern: result.data.concern,
    skillDelta,
    degraded: result.meta.degraded,
  };
}

export function pastReviews(userId: string) {
  return all<{
    week_start: string;
    completion: number;
    hours: number;
    summary: string | null;
    skill_delta: string | null;
    adjustments: string | null;
  }>(
    `SELECT week_start, completion, hours, summary, skill_delta, adjustments
     FROM weekly_reviews WHERE user_id = ? ORDER BY week_start DESC LIMIT 12`,
    userId
  ).map((r) => ({
    weekStart: r.week_start,
    completion: r.completion,
    hours: r.hours,
    summary: r.summary,
    skillDelta: parseJson<Record<string, number>>(r.skill_delta, {}),
    adjustment: parseJson<Adjustment | null>(r.adjustments, null),
  }));
}
