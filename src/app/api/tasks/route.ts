/**
 * 任务
 *   GET   /api/tasks   看板数据 + 打卡统计 + 提醒
 *   POST  /api/tasks   生成本周计划 / 更新任务状态 / 新建自定义任务
 */
import { z } from "zod";
import { authed, authedBody } from "@/lib/api/handler";
import {
  listTasks,
  markOverdue,
  generateWeekPlan,
  updateTaskStatus,
  checkinStats,
  mondayOf,
} from "@/lib/domain/tasks";
import { run, one, newId, nowIso } from "@/lib/db/query";
import { decayWarnings } from "@/lib/domain/trends";
import { readConstraints } from "@/lib/domain/path-recall";
import { toLocalDate } from "@/lib/domain/pacing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed((user) => {
  const overdueCount = markOverdue(user.id);
  const tasks = listTasks(user.id);
  const checkins = checkinStats(user.id);
  const constraints = readConstraints(user.id);
  const weekStart = mondayOf();

  const thisWeek = tasks.filter(
    (t) => t.dueDate && t.dueDate >= weekStart
  );
  const plannedHours =
    Math.round(
      thisWeek
        .filter((t) => t.status !== "dropped")
        .reduce((s, t) => s + t.estHours, 0) * 10
    ) / 10;

  // ── 提醒中心 ────────────────────────────────────────────
  const reminders: Array<{
    kind: string;
    level: "info" | "warn" | "danger";
    text: string;
  }> = [];

  if (overdueCount > 0) {
    reminders.push({
      kind: "overdue",
      level: "warn",
      text: `有 ${overdueCount} 个任务已过期。过期不是失败，把它重新排到本周或直接放弃都比一直挂着好`,
    });
  }

  const today = toLocalDate(new Date());
  const dueToday = tasks.filter(
    (t) => t.dueDate === today && ["todo", "doing"].includes(t.status)
  );
  if (dueToday.length > 0) {
    reminders.push({
      kind: "due_today",
      level: "info",
      text: `今天有 ${dueToday.length} 个任务到期，共约 ${
        Math.round(dueToday.reduce((s, t) => s + t.estHours, 0) * 10) / 10
      } 小时`,
    });
  }

  if (!checkins.recent.some((c) => c.date === today)) {
    reminders.push({
      kind: "checkin",
      level: "info",
      text:
        checkins.streak > 0
          ? `已连续打卡 ${checkins.streak} 天，今天还没打卡`
          : "今天还没打卡。持续性比单次强度更重要",
    });
  }

  const decay = decayWarnings(user.id).filter((d) => d.urgency !== "low");
  if (decay.length > 0) {
    reminders.push({
      kind: "decay",
      level: "warn",
      text: `${decay
        .slice(0, 2)
        .map((d) => d.skillName)
        .join("、")}等 ${decay.length} 项技能已接近半衰期，建议安排复训`,
    });
  }

  if (plannedHours > constraints.weeklyHours * 1.3) {
    reminders.push({
      kind: "overload",
      level: "danger",
      text: `本周已排 ${plannedHours} 小时，超出你声明的 ${constraints.weeklyHours} 小时较多。建议放弃或延后一部分——排一份做不完的计划比不排更糟`,
    });
  }

  return {
    ok: true,
    tasks,
    checkins,
    reminders,
    week: {
      start: weekStart,
      budgetHours: constraints.weeklyHours,
      plannedHours,
      doneHours:
        Math.round(
          thisWeek
            .filter((t) => t.status === "done")
            .reduce((s, t) => s + (t.actualHours ?? t.estHours), 0) * 10
        ) / 10,
    },
    stats: {
      todo: tasks.filter((t) => t.status === "todo").length,
      doing: tasks.filter((t) => t.status === "doing").length,
      done: tasks.filter((t) => t.status === "done").length,
      overdue: tasks.filter((t) => t.status === "overdue").length,
    },
  };
});

/**
 * 截止日期必须是真实的 YYYY-MM-DD
 *
 * 原来只限了长度，"not-a-date" 能存进去。后果是日期比较全失效：
 * markOverdue 用 due_date < today 做字符串比较，"n" > "2" 所以永远不会
 * 被判为过期；界面上还会直接显示「截止 not-a-date」。
 * 校验到「能被解析成同一天」为止，顺手挡掉 2026-02-31 这类假日期。
 */
const DueDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00`);
    if (Number.isNaN(d.getTime())) return false;
    // 2026-02-31 会被 Date 规整成 3 月 3 日，回写比较即可识别
    const back = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
    return back === v;
  }, "日期不存在");

const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate_week") }),
  z.object({
    action: z.literal("set_status"),
    taskId: z.string().min(1),
    status: z.enum(["todo", "doing", "done", "dropped"]),
    actualHours: z.number().min(0).max(100).optional(),
  }),
  z.object({
    action: z.literal("create"),
    title: z.string().min(1).max(100),
    detail: z.string().max(500).optional(),
    acceptance: z.string().max(300).optional(),
    estHours: z.number().min(0.5).max(40),
    dueDate: DueDateSchema.optional(),
  }),
  z.object({
    action: z.literal("reschedule"),
    taskId: z.string().min(1),
    dueDate: DueDateSchema,
  }),
]);

export const POST = authedBody(ActionSchema, (input, user) => {
  if (input.action === "generate_week") {
    const plan = generateWeekPlan(user.id);
    return { ok: true, plan, tasks: listTasks(user.id) };
  }

  if (input.action === "set_status") {
    const r = updateTaskStatus(
      user.id,
      input.taskId,
      input.status,
      input.actualHours
    );
    return {
      ok: true,
      ...r,
      tasks: listTasks(user.id),
      message: r.unitCompleted
        ? `「${r.unitTitle}」这个学习单元的所有任务都完成了`
        : undefined,
    };
  }

  if (input.action === "reschedule") {
    const exists = one<{ id: string }>(
      `SELECT id FROM tasks WHERE id = ? AND user_id = ?`,
      input.taskId,
      user.id
    );
    if (!exists) throw new Error("任务不存在或无权访问");
    run(
      `UPDATE tasks SET due_date = ?, status = 'todo', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      input.dueDate,
      nowIso(),
      input.taskId,
      user.id
    );
    return { ok: true, tasks: listTasks(user.id) };
  }

  // create
  const ts = nowIso();
  const id = newId("t");
  run(
    `INSERT INTO tasks
      (id, user_id, unit_id, title, detail, acceptance, est_hours, difficulty,
       due_date, status, created_at, updated_at)
     VALUES (?,?,NULL,?,?,?,?,2,?,'todo',?,?)`,
    id,
    user.id,
    input.title,
    input.detail ?? null,
    input.acceptance ?? null,
    input.estHours,
    input.dueDate ?? null,
    ts,
    ts
  );
  return { ok: true, taskId: id, tasks: listTasks(user.id) };
});
