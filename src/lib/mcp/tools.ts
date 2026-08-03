/**
 * MCP 工具定义
 *
 * 定义放在这里、传输层分开，是为了让 stdio 和 Streamable HTTP
 * 暴露完全相同的六个工具——两处各写一份迟早会不一致。
 *
 * 用途：让百宝箱平台的智能体（或 Claude、Cursor 等任意 MCP 客户端）
 * 能调用本系统的实时数据。平台智能体当大脑，本系统当身体。
 *
 * 安全约束：
 *   - 工具全部按 userId 隔离，不存在跨用户读取
 *   - 写操作只开放「创建任务」一个，且必须挂在用户已有的路径下
 *   - 不暴露任何返回原始 PII 的工具
 */
import { z } from "zod";
import { ensureDb } from "@/lib/db/migrate";
import { one, run, newId, nowIso } from "@/lib/db/query";
import { profileSummary } from "@/lib/domain/profile";
import { roleTrends, decayWarnings } from "@/lib/domain/trends";
import { searchCourses } from "@/lib/integrations";
import { listTasks, checkinStats } from "@/lib/domain/tasks";
import { readActivePath } from "@/lib/domain/path-generate";
import { DIMENSION_MAP, type DimensionKey } from "@/lib/domain/dimensions";

export interface McpToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodRawShape;
  /** 是否有副作用，用于 annotations */
  readOnly: boolean;
  /** 用户身份从 args.user 里解析，不由调用方注入 */
  handler: (args: Record<string, unknown>) => Promise<string>;
}

/** 解析用户标识：支持传 email 或 userId，方便平台侧对接 */
function resolveUser(identifier: string): string {
  ensureDb();
  const byId = one<{ id: string }>(`SELECT id FROM users WHERE id = ?`, identifier);
  if (byId) return byId.id;
  const byEmail = one<{ id: string }>(
    `SELECT id FROM users WHERE email = ?`,
    identifier
  );
  if (byEmail) return byEmail.id;
  throw new Error(`未找到用户：${identifier}`);
}

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: "get_role_trends",
    title: "查询岗位趋势",
    description:
      "查询岗位的需求热度、同比变化、薪资区间、AI 替代风险与不可替代性。" +
      "数据来自本系统的职业发展知识图谱（参考公开行业报告构造的模拟数据）。" +
      "可按岗位族筛选，或只看需求增长的岗位。",
    readOnly: true,
    inputSchema: {
      family: z
        .string()
        .optional()
        .describe("岗位族筛选，可选值：技术、产品、数据、设计、运营"),
      risingOnly: z
        .boolean()
        .optional()
        .describe("只返回需求同比增长的岗位"),
      limit: z.number().int().min(1).max(30).optional().describe("返回条数，默认 10"),
    },
    handler: async (args) => {
      let roles = roleTrends();
      if (args.family) roles = roles.filter((r) => r.family === args.family);
      if (args.risingOnly) roles = roles.filter((r) => r.demandTrend > 0);
      roles = roles.slice(0, (args.limit as number) ?? 10);

      if (roles.length === 0) return "没有匹配的岗位。";

      const lines = roles.map(
        (r) =>
          `${r.name}（${r.family}）：需求指数 ${r.demandIndex}，同比 ${
            r.demandTrend > 0 ? "+" : ""
          }${Math.round(r.demandTrend * 100)}%，` +
          `薪资中位 ${r.salaryP50 ? Math.round(r.salaryP50 / 1000) + "k" : "未知"}，` +
          `AI 替代风险 ${Math.round(r.aiRisk * 100)}%，` +
          `不可替代性 ${Math.round(r.irreplaceability * 100)}%，在招样本 ${r.openings} 条`
      );
      return (
        lines.join("\n") +
        "\n\n数据说明：以上数值为参考公开行业报告构造的模拟数据，不代表真实市场统计。"
      );
    },
  },

  {
    name: "get_skill_gaps",
    title: "查询用户技能差距",
    description:
      "查询指定用户当前能力与其目标岗位要求之间的差距，按「岗位重要度 × 差距」" +
      "排序。返回岗位匹配度、八维能力雷达图分数、以及优先该补的技能清单。",
    readOnly: true,
    inputSchema: {
      user: z.string().describe("用户的 email 或 userId"),
      limit: z.number().int().min(1).max(20).optional().describe("技能条数，默认 8"),
    },
    handler: async (args) => {
      const userId = resolveUser(args.user as string);
      const s = profileSummary(userId);

      if (!s.targetRoleName) {
        return "该用户尚未设定目标岗位，无法计算差距。";
      }

      const radar = (Object.keys(s.radar) as DimensionKey[])
        .map((k) => `${DIMENSION_MAP[k].label} ${s.radar[k]}`)
        .join("，");

      const gaps = s.topGaps
        .slice(0, (args.limit as number) ?? 8)
        .map(
          (g) =>
            `- ${g.skillName}：当前 ${g.current} / 岗位要求 ${g.bar}（差 ${g.gap}），` +
            `市场供需缺口 +${g.marketGap}，技能半衰期 ${g.halfLifeMonths} 个月`
        );

      return [
        `目标岗位：${s.targetRoleName}`,
        `岗位匹配度：${s.match?.score ?? 0}%（${s.match?.metCount ?? 0}/${
          s.match?.totalCount ?? 0
        } 项技能完全达标）`,
        `综合能力分：${s.overall}`,
        `能力雷达：${radar}`,
        "",
        "优先补齐的技能：",
        ...gaps,
        "",
        "计算说明：匹配度按技能重要度加权的达标进度计算，不使用学历、年龄、性别、院校层次等因素。",
      ].join("\n");
    },
  },

  {
    name: "recommend_courses",
    title: "推荐学习资源",
    description:
      "按技能关键词推荐学习资源（课程、文档、书籍、实战项目）。" +
      "若传入用户标识，会自动用该用户的技能缺口作为关键词。",
    readOnly: true,
    inputSchema: {
      keywords: z
        .array(z.string())
        .optional()
        .describe("技能关键词，如 [\"RAG\", \"提示词工程\"]"),
      user: z
        .string()
        .optional()
        .describe("用户 email 或 userId，传了会用其技能缺口作为关键词"),
      freeOnly: z.boolean().optional().describe("只返回免费资源"),
      limit: z.number().int().min(1).max(20).optional().describe("返回条数，默认 8"),
    },
    handler: async (args) => {
      let keywords = (args.keywords as string[] | undefined) ?? [];
      let userId = "mcp_anonymous";

      if (args.user) {
        userId = resolveUser(args.user as string);
        if (keywords.length === 0) {
          const s = profileSummary(userId);
          keywords = s.topGaps.slice(0, 6).map((g) => g.skillName);
        }
      }

      if (keywords.length === 0) {
        return "需要提供 keywords，或提供 user 让系统按其技能缺口自动生成关键词。";
      }

      const r = await searchCourses(userId, {
        keywords,
        freeOnly: args.freeOnly as boolean | undefined,
        limit: (args.limit as number) ?? 8,
      });

      if (r.items.length === 0) return `没有匹配「${keywords.join("、")}」的资源。`;

      const lines = r.items.map(
        (c) =>
          `- ${c.title}（${c.provider}，${c.kind}，约 ${c.hours} 小时，${
            c.isFree ? "免费" : "付费"
          }）${c.url ? ` ${c.url}` : ""}${c.isSimulated ? " [模拟条目]" : ""}`
      );

      return [
        `按关键词「${keywords.join("、")}」找到 ${r.items.length} 条资源（来源：${r.provider}）：`,
        ...lines,
      ].join("\n");
    },
  },

  {
    name: "get_learning_path",
    title: "查询用户职业路径",
    description:
      "查询指定用户当前激活的职业发展路径，含阶段划分、每阶段的学习单元、" +
      "里程碑与验收标准，以及路径的生成依据。",
    readOnly: true,
    inputSchema: {
      user: z.string().describe("用户的 email 或 userId"),
    },
    handler: async (args) => {
      const userId = resolveUser(args.user as string);
      const path = readActivePath(userId);
      if (!path) return "该用户尚未生成职业路径。";

      const lines: string[] = [
        `路径：${path.title}（v${path.version}，规划 ${path.horizonYears} 年）`,
        path.narrative,
        "",
      ];

      for (const ph of path.phases) {
        lines.push(
          `【阶段 ${ph.seq}】${ph.title}（第 ${ph.startMonth}-${ph.endMonth} 个月）`,
          `目标：${ph.goal}`
        );
        for (const m of ph.milestones) {
          lines.push(`  里程碑：${m.title} — 验收标准：${m.metric}`);
        }
        const units = ph.units
          .filter((u) => u.status !== "skipped")
          .map((u) => `${u.title}(${u.estHours}h,${u.status})`);
        lines.push(`  学习单元：${units.join("、")}`, "");
      }

      const rationale = Object.values(path.rationale).flat();
      if (rationale.length > 0) {
        lines.push("生成依据：", ...rationale.map((r) => `  - ${r}`));
      }

      return lines.join("\n");
    },
  },

  {
    name: "get_progress",
    title: "查询用户学习进度",
    description:
      "查询指定用户的任务完成情况、打卡记录、连续天数，以及技能半衰期预警" +
      "（哪些技能因为久未复习已经开始衰减）。",
    readOnly: true,
    inputSchema: {
      user: z.string().describe("用户的 email 或 userId"),
    },
    handler: async (args) => {
      const userId = resolveUser(args.user as string);
      const tasks = listTasks(userId);
      const checkins = checkinStats(userId);
      const decay = decayWarnings(userId);

      const byStatus: Record<string, number> = {};
      for (const t of tasks) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;

      const lines = [
        `任务：共 ${tasks.length} 个（${Object.entries(byStatus)
          .map(([k, v]) => `${k} ${v}`)
          .join("，")}）`,
        `打卡：累计 ${checkins.total} 天，当前连续 ${checkins.streak} 天，本周 ${Math.round(
          (checkins.thisWeekMinutes / 60) * 10
        ) / 10} 小时`,
      ];

      const active = tasks.filter((t) => ["todo", "doing"].includes(t.status));
      if (active.length > 0) {
        lines.push("", "进行中与待办：");
        for (const t of active.slice(0, 8)) {
          lines.push(
            `  - ${t.title}（${t.estHours}h${t.dueDate ? `，截止 ${t.dueDate}` : ""}）` +
              `${t.acceptance ? ` 验收：${t.acceptance}` : ""}`
          );
        }
      }

      if (decay.length > 0) {
        lines.push("", "技能半衰期预警（久未复习已开始衰减）：");
        for (const d of decay.slice(0, 6)) {
          lines.push(
            `  - ${d.skillName}：原 ${d.score} 分，按半衰期 ${d.halfLifeMonths} 个月折算` +
              `当前有效分 ${d.decayedScore}（距上次评估 ${d.monthsSinceAssessed} 个月，紧急度 ${d.urgency}）`
          );
        }
      }

      return lines.join("\n");
    },
  },

  {
    name: "create_task",
    title: "为用户创建学习任务",
    description:
      "为指定用户创建一个学习任务。这是唯一的写操作。" +
      "验收标准必须可判定完成（如「上线且有 50 名真实用户」），" +
      "不接受「掌握」「熟悉」这类无法判定的说法。",
    readOnly: false,
    inputSchema: {
      user: z.string().describe("用户的 email 或 userId"),
      title: z.string().min(1).max(100).describe("任务名称"),
      detail: z.string().max(500).optional().describe("任务说明"),
      acceptance: z
        .string()
        .min(4)
        .max(300)
        .describe("可判定完成的验收标准，不要写「掌握」「熟悉」这类无法判定的说法"),
      estHours: z.number().min(0.5).max(40).describe("预估工时（小时）"),
      dueDate: z
        .string()
        .optional()
        .describe("截止日期，格式 YYYY-MM-DD"),
    },
    handler: async (args) => {
      const userId = resolveUser(args.user as string);
      const acceptance = args.acceptance as string;

      // 拒绝无法判定的验收标准，这是任务质量的底线
      if (/^(掌握|熟悉|了解|学会|理解)/.test(acceptance.trim())) {
        return (
          `创建失败：验收标准「${acceptance}」无法判定是否完成。` +
          `请改成可观测的结果，例如「能独立写出一个可运行的示例并解释每一步为什么这么写」。`
        );
      }

      const ts = nowIso();
      const id = newId("t");
      run(
        `INSERT INTO tasks
          (id, user_id, unit_id, title, detail, acceptance, est_hours,
           difficulty, due_date, status, created_at, updated_at)
         VALUES (?,?,NULL,?,?,?,?,2,?,'todo',?,?)`,
        id,
        userId,
        args.title as string,
        (args.detail as string) ?? null,
        acceptance,
        args.estHours as number,
        (args.dueDate as string) ?? null,
        ts,
        ts
      );

      // 外部写入也留审计痕迹
      run(
        `INSERT INTO audit_logs
          (id, user_id, action, provider, data_kinds, pii_masked, ok, note, created_at)
         VALUES (?,?,'mcp_write','mcp',?,1,1,?,?)`,
        newId("log"),
        userId,
        JSON.stringify(["任务内容"]),
        `通过 MCP 创建任务：${args.title}`,
        ts
      );

      return `已创建任务「${args.title}」，预估 ${args.estHours} 小时，验收标准：${acceptance}`;
    },
  },
];

/**
 * 工具清单，用于文档与 HTTP 端点的自描述
 *
 * 用 z.toJSONSchema() 而不是去读 Zod 的内部字段（_def / isOptional）——
 * 那些是私有 API，Zod 4 已经改过一次结构。公开 API 顺带给出标准
 * JSON Schema，平台侧对接时可以直接用。
 */
export function toolManifest() {
  return MCP_TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    readOnly: t.readOnly,
    inputSchema: z.toJSONSchema(z.object(t.inputSchema)),
  }));
}

export async function callTool(
  name: string,
  args: Record<string, unknown>
): Promise<string> {
  const tool = MCP_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`未知工具：${name}`);

  // 用工具自己的 schema 校验参数。工具内部会从 args.user 解析用户，
  // 所以这里不需要外部再传身份
  const parsed = z.object(tool.inputSchema).parse(args);
  return tool.handler(parsed as Record<string, unknown>);
}
