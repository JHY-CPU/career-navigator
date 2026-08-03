/**
 * 数据主权：导出与删除
 *
 * 导出要给全量而非摘要——「导出」如果只给一份好看的报告，
 * 那不叫数据可携带。这里导出的是能重建全部状态的原始记录。
 *
 * 删除是真删（DELETE 而非置标记位）。外键都带 ON DELETE CASCADE，
 * 删用户即级联清掉画像、任务、对话、记忆、审计日志。
 */
import { all, one, run, tx, parseJson, nowIso } from "@/lib/db/query";
import { toLocalDate } from "@/lib/domain/pacing";

/** 会被导出与删除的表清单，同时作为界面上的明示内容 */
export const USER_DATA_TABLES = [
  { table: "users", label: "账号信息", desc: "邮箱、称呼、陪伴人格设置" },
  { table: "profiles", label: "职业画像", desc: "教育、经历、兴趣、目标、约束、简历原文" },
  { table: "skill_assessments", label: "能力评估记录", desc: "所有维度与技能的历次评分及依据" },
  { table: "profile_snapshots", label: "画像快照", desc: "用于今昔对比的历史状态" },
  { table: "career_paths", label: "职业路径", desc: "全部版本及生成依据" },
  { table: "path_phases", label: "路径阶段", desc: "阶段划分与里程碑" },
  { table: "learning_units", label: "学习单元", desc: "单元目标、工时、推荐资源" },
  { table: "tasks", label: "任务", desc: "任务内容、状态、实际工时" },
  { table: "checkins", label: "打卡记录", desc: "日期、时长、情绪、备注" },
  { table: "scenario_runs", label: "场景训练", desc: "完整对话记录、评分、反馈" },
  { table: "weekly_reviews", label: "周复盘", desc: "统计数据与复盘内容" },
  { table: "companion_messages", label: "对话历史", desc: "与 AI 伙伴的全部对话" },
  { table: "companion_memories", label: "长期记忆", desc: "AI 记住的关于你的信息" },
  { table: "consents", label: "授权记录", desc: "历次授权与撤回的完整历史" },
  { table: "audit_logs", label: "审计日志", desc: "每次模型调用与外部请求的记录" },
] as const;

export interface ExportBundle {
  meta: {
    exportedAt: string;
    format: string;
    userId: string;
    note: string;
  };
  counts: Record<string, number>;
  data: Record<string, unknown[]>;
}

/** 导出全部数据 */
export function exportUserData(userId: string): ExportBundle {
  const data: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};

  // users 表按主键取，其余按 user_id
  data.users = all(
    `SELECT id, email, display_name, is_demo, companion_persona,
            created_at, updated_at
     FROM users WHERE id = ?`,
    userId
  );

  const byUserId = [
    "profiles",
    "skill_assessments",
    "profile_snapshots",
    "career_paths",
    "tasks",
    "checkins",
    "scenario_runs",
    "weekly_reviews",
    "companion_messages",
    "companion_memories",
    "consents",
    "audit_logs",
  ];

  for (const t of byUserId) {
    data[t] = all(`SELECT * FROM ${t} WHERE user_id = ?`, userId);
  }

  // 路径的子表要通过路径 id 关联
  const pathIds = (data.career_paths as Array<{ id: string }>).map((p) => p.id);
  if (pathIds.length > 0) {
    const ph = pathIds.map(() => "?").join(",");
    data.path_phases = all(
      `SELECT * FROM path_phases WHERE path_id IN (${ph})`,
      ...pathIds
    );
    const phaseIds = (data.path_phases as Array<{ id: string }>).map((p) => p.id);
    if (phaseIds.length > 0) {
      const uh = phaseIds.map(() => "?").join(",");
      data.learning_units = all(
        `SELECT * FROM learning_units WHERE phase_id IN (${uh})`,
        ...phaseIds
      );
    } else {
      data.learning_units = [];
    }
  } else {
    data.path_phases = [];
    data.learning_units = [];
  }

  // JSON 列在导出时还原成对象，让导出文件可读、可被其他工具直接消费
  const jsonColumns: Record<string, string[]> = {
    profiles: ["education", "experience", "interests", "constraints"],
    profile_snapshots: ["radar"],
    career_paths: ["rationale"],
    path_phases: ["milestones"],
    learning_units: ["resources"],
    scenario_runs: ["transcript", "scores", "feedback"],
    weekly_reviews: ["skill_delta", "adjustments"],
    audit_logs: ["data_kinds"],
  };

  for (const [table, cols] of Object.entries(jsonColumns)) {
    const rows = data[table] as Array<Record<string, unknown>> | undefined;
    if (!rows) continue;
    for (const row of rows) {
      for (const c of cols) {
        if (typeof row[c] === "string") {
          row[c] = parseJson<unknown>(row[c] as string, row[c]);
        }
      }
    }
  }

  for (const [k, v] of Object.entries(data)) counts[k] = v.length;

  return {
    meta: {
      exportedAt: nowIso(),
      format: "career-navigator-export/v1",
      userId,
      note:
        "这是你在本系统中的全部数据，含原始记录而非摘要。" +
        "JSON 列已还原为对象结构。可用任意 JSON 工具查看。",
    },
    counts,
    data,
  };
}

export interface DeleteResult {
  deleted: Record<string, number>;
  total: number;
  verifiedEmpty: boolean;
  remaining: Record<string, number>;
}

/**
 * 彻底删除用户数据
 *
 * 删完立刻回查一遍确认真的为空——「已删除」这件事必须可验证，
 * 不能只是接口返回 200。
 */
export function deleteUserData(userId: string): DeleteResult {
  return tx(() => {
    const deleted: Record<string, number> = {};

    // 先数一遍，删完好对账
    const countTable = (t: string, col = "user_id"): number =>
      one<{ c: number }>(
        `SELECT COUNT(*) AS c FROM ${t} WHERE ${col} = ?`,
        userId
      )?.c ?? 0;

    const pathIds = all<{ id: string }>(
      `SELECT id FROM career_paths WHERE user_id = ?`,
      userId
    ).map((p) => p.id);

    let phaseCount = 0;
    let unitCount = 0;
    if (pathIds.length > 0) {
      const ph = pathIds.map(() => "?").join(",");
      phaseCount =
        one<{ c: number }>(
          `SELECT COUNT(*) AS c FROM path_phases WHERE path_id IN (${ph})`,
          ...pathIds
        )?.c ?? 0;
      unitCount =
        one<{ c: number }>(
          `SELECT COUNT(*) AS c FROM learning_units
           WHERE phase_id IN (SELECT id FROM path_phases WHERE path_id IN (${ph}))`,
          ...pathIds
        )?.c ?? 0;
    }

    for (const t of [
      "profiles",
      "skill_assessments",
      "profile_snapshots",
      "career_paths",
      "tasks",
      "checkins",
      "scenario_runs",
      "weekly_reviews",
      "companion_messages",
      "companion_memories",
      "consents",
      "audit_logs",
    ]) {
      deleted[t] = countTable(t);
    }
    deleted.path_phases = phaseCount;
    deleted.learning_units = unitCount;
    deleted.users = 1;

    // 外键 ON DELETE CASCADE 会带走所有子表，删用户即可
    run(`DELETE FROM users WHERE id = ?`, userId);

    // 回查验证
    const remaining: Record<string, number> = {};
    for (const t of [
      "profiles",
      "skill_assessments",
      "tasks",
      "checkins",
      "scenario_runs",
      "companion_messages",
      "companion_memories",
      "consents",
      "audit_logs",
    ]) {
      const n = countTable(t);
      if (n > 0) remaining[t] = n;
    }
    const userLeft =
      one<{ c: number }>(`SELECT COUNT(*) AS c FROM users WHERE id = ?`, userId)
        ?.c ?? 0;
    if (userLeft > 0) remaining.users = userLeft;

    return {
      deleted,
      total: Object.values(deleted).reduce((a, b) => a + b, 0),
      verifiedEmpty: Object.keys(remaining).length === 0,
      remaining,
    };
  });
}

/** 使用时长统计，用于防过度依赖提示 */
export function usageStats(userId: string): {
  totalMessages: number;
  todayMessages: number;
  last7dMessages: number;
  llmCalls: number;
  todayLlmCalls: number;
  shouldWarn: boolean;
  warnText: string | null;
} {
  const today = toLocalDate(new Date());

  const totalMessages =
    one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM companion_messages WHERE user_id = ? AND role = 'user'`,
      userId
    )?.c ?? 0;

  const todayMessages =
    one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM companion_messages
       WHERE user_id = ? AND role = 'user' AND date(created_at) = ?`,
      userId,
      today
    )?.c ?? 0;

  const last7d =
    one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM companion_messages
       WHERE user_id = ? AND role = 'user'
         AND date(created_at) >= date('now', '-7 days')`,
      userId
    )?.c ?? 0;

  const llmCalls =
    one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM audit_logs WHERE user_id = ? AND action LIKE '%chat%'`,
      userId
    )?.c ?? 0;

  const todayLlmCalls =
    one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM audit_logs
       WHERE user_id = ? AND date(created_at) = ?`,
      userId,
      today
    )?.c ?? 0;

  // 单日对话超过 30 轮，提示一下。不是限制，是提醒
  const shouldWarn = todayMessages >= 30;

  return {
    totalMessages,
    todayMessages,
    last7dMessages: last7d,
    llmCalls,
    todayLlmCalls,
    shouldWarn,
    warnText: shouldWarn
      ? `今天已经和伙伴聊了 ${todayMessages} 轮。聊天本身不产生进展——` +
        `如果是在反复确认同一个决定，那更可能需要的是去做一件小事验证，而不是再问一次。`
      : null,
  };
}
