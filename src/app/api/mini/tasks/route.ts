/**
 * 小程序任务接口：GET/POST /api/mini/tasks
 *
 * 与 /api/tasks 的区别是裁剪：只给本周相关的任务、字段更少，
 * 移动端列表不需要 detail、difficulty、unitId 这些。
 *
 * 写操作只开放两个：任务状态流转、打卡。
 * 生成周计划、局部重规划这些留在 webview 里——
 * 它们的结果需要看完整的路径上下文才能判断，
 * 在手机小屏上做这类决策容易出错。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/lib/db/migrate";
import { currentUser } from "@/lib/auth/session";
import {
  listTasks,
  markOverdue,
  updateTaskStatus,
  saveCheckin,
  checkinStats,
} from "@/lib/domain/tasks";
import { mondayOf, toLocalDate } from "@/lib/domain/pacing";
import { readConstraints } from "@/lib/domain/path-recall";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function notLoggedIn() {
  return NextResponse.json({
    ok: false,
    error: "还没有登录。请先在 Web 端登录",
    needLogin: true,
  });
}

export async function GET() {
  ensureDb();
  const user = await currentUser();
  if (!user) return notLoggedIn();

  markOverdue(user.id);
  const all = listTasks(user.id);
  const checkins = checkinStats(user.id);
  const constraints = readConstraints(user.id);
  const weekStart = mondayOf();
  const today = toLocalDate(new Date());

  // 手机上只关心「现在要做什么」：未完成的全给，已完成的只给本周的
  const active = all.filter((t) => ["todo", "doing", "overdue"].includes(t.status));
  const doneThisWeek = all.filter(
    (t) => t.status === "done" && t.dueDate && t.dueDate >= weekStart
  );

  const slim = (t: (typeof all)[number]) => ({
    id: t.id,
    title: t.title,
    acceptance: t.acceptance,
    estHours: t.estHours,
    dueDate: t.dueDate,
    status: t.status,
    // 前端不用自己算日期比较，服务端直接给标记
    isToday: t.dueDate === today,
    isOverdue: t.status === "overdue",
  });

  const plannedHours =
    Math.round(
      all
        .filter((t) => t.dueDate && t.dueDate >= weekStart && t.status !== "dropped")
        .reduce((s, t) => s + t.estHours, 0) * 10
    ) / 10;

  return NextResponse.json({
    ok: true,
    today,
    weekStart,
    tasks: active.map(slim),
    doneThisWeek: doneThisWeek.map(slim),
    stats: {
      todo: all.filter((t) => t.status === "todo").length,
      doing: all.filter((t) => t.status === "doing").length,
      done: all.filter((t) => t.status === "done").length,
      overdue: all.filter((t) => t.status === "overdue").length,
    },
    week: {
      budgetHours: constraints.weeklyHours,
      plannedHours,
      doneHours:
        Math.round(
          doneThisWeek.reduce((s, t) => s + (t.actualHours ?? t.estHours), 0) * 10
        ) / 10,
    },
    checkin: {
      streak: checkins.streak,
      total: checkins.total,
      thisWeekMinutes: checkins.thisWeekMinutes,
      checkedToday: checkins.recent.some((c) => c.date === today),
      // 最近 14 天，画热力条用
      recent: checkins.recent.slice(0, 14).map((c) => ({
        date: c.date,
        minutes: c.minutes,
        mood: c.mood,
      })),
    },
  });
}

const BodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_status"),
    taskId: z.string().min(1),
    status: z.enum(["todo", "doing", "done", "dropped"]),
    actualHours: z.number().min(0).max(100).optional(),
  }),
  z.object({
    action: z.literal("checkin"),
    minutes: z.number().int().min(0).max(1440),
    mood: z.enum(["great", "ok", "tired", "stuck", "anxious"]).optional(),
  }),
]);

export async function POST(request: Request) {
  ensureDb();
  const user = await currentUser();
  if (!user) return notLoggedIn();

  const raw = await request.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({
      ok: false,
      error: parsed.error.issues[0]?.message ?? "参数不合法",
    });
  }
  const input = parsed.data;

  try {
    if (input.action === "checkin") {
      const stats = saveCheckin(user.id, {
        minutes: input.minutes,
        mood: input.mood,
      });
      return NextResponse.json({
        ok: true,
        streak: stats.streak,
        message:
          input.mood === "stuck"
            ? "卡住了先别硬扛，去 AI 伙伴那儿说说卡在哪"
            : `打卡完成，连续 ${stats.streak} 天`,
      });
    }

    const r = updateTaskStatus(
      user.id,
      input.taskId,
      input.status,
      input.actualHours
    );
    return NextResponse.json({
      ok: true,
      unitCompleted: r.unitCompleted,
      message: r.unitCompleted
        ? `「${r.unitTitle}」这个学习单元全部完成了`
        : undefined,
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      error: err instanceof Error ? err.message : "操作失败",
    });
  }
}
