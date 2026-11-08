/**
 * 小程序摘要：GET /api/mini/summary
 *
 * 给小程序原生首页用的轻量只读接口。刻意做得很窄：
 *   - 只返回几个数字，不返回画像明细、对话记录、简历原文
 *   - 只读，所有写操作都在 webview 里完成
 *
 * 后者是为了避免两端各写一套业务逻辑。小程序里再实现一遍打卡、
 * 任务流转，迟早会和 Web 端的规则不一致（比如难度自适应的阈值）。
 *
 * 跨端带 Cookie 需要小程序请求时显式传，未登录时返回明确提示
 * 而不是 401——小程序里弹 401 用户不知道该做什么。
 */
import { NextResponse } from "next/server";
import { ensureDb } from "@/lib/db/migrate";
import { currentUser } from "@/lib/auth/session";
import { profileSummary } from "@/lib/domain/profile";
import { checkinStats } from "@/lib/domain/tasks";
import { one } from "@/lib/db/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  ensureDb();
  // 用 currentUser 而非 requireUser：后者会抛出 401，
  // 而小程序里弹 401 用户不知道该做什么，宁可返回明确的中文提示
  const user = await currentUser();

  if (!user) {
    // needLogin 保留给现有小程序页面读（它们靠这个字段跳登录页），
    // 同时补上统一的 ok:false + code，让 Web 与小程序共用同一套错误判断
    return NextResponse.json({
      ok: false,
      code: "UNAUTHORIZED",
      error: "还没有登录。请先在 Web 端登录，或点下方任一入口进入后登录",
      needLogin: true,
    });
  }

  const summary = profileSummary(user.id);
  const checkins = checkinStats(user.id);

  const taskCounts = one<{ todo: number; done: number; overdue: number }>(
    `SELECT
       SUM(CASE WHEN status IN ('todo','doing') THEN 1 ELSE 0 END) AS todo,
       SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
       SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) AS overdue
     FROM tasks WHERE user_id = ?`,
    user.id
  );

  return NextResponse.json({
    ok: true,
    displayName: user.displayName,
    overall: summary.overall,
    assessedCount: summary.assessed.length,
    // 雷达数据一并返回，小程序原生雷达图页不用再请求一次。
    // payload 很小（8 个数字 ×2），省一次往返比省几百字节划算
    radar: summary.radar,
    benchmark: summary.benchmark,
    assessed: summary.assessed,
    topGaps: summary.topGaps.slice(0, 5).map((g) => ({
      skill: g.skillName,
      current: g.current,
      bar: g.bar,
      gap: g.gap,
    })),
    matchScore: summary.match?.score ?? null,
    targetRole: summary.targetRoleName,
    completeness: Math.round(summary.completeness * 100),
    streak: checkins.streak,
    thisWeekHours: Math.round((checkins.thisWeekMinutes / 60) * 10) / 10,
    tasks: {
      pending: taskCounts?.todo ?? 0,
      done: taskCounts?.done ?? 0,
      overdue: taskCounts?.overdue ?? 0,
    },
    topGap:
      summary.topGaps.length > 0
        ? {
            skill: summary.topGaps[0].skillName,
            current: summary.topGaps[0].current,
            bar: summary.topGaps[0].bar,
          }
        : null,
  });
}
