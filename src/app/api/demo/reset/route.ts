/**
 * 重置演示数据：POST /api/demo/reset
 *
 * 只清理 is_demo=1 的账号及其级联数据，真实注册用户不受影响。
 * 用途：演示排练完想恢复初始状态，或种子数据更新后让改动生效。
 *
 * 生产环境默认禁用，避免误触。
 */
import { NextResponse } from "next/server";
import { ensureDb } from "@/lib/db/migrate";
import { all, run, tx } from "@/lib/db/query";
import { seedAll } from "@/lib/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_DEMO_RESET !== "true"
  ) {
    return NextResponse.json(
      { ok: false, error: "生产环境已禁用重置。需启用请设置 ALLOW_DEMO_RESET=true" },
      { status: 403 }
    );
  }

  ensureDb();

  const removed = tx(() => {
    const demos = all<{ id: string }>(`SELECT id FROM users WHERE is_demo = 1`);
    // 外键都带 ON DELETE CASCADE，删用户即级联清理画像/任务/对话等
    for (const d of demos) run(`DELETE FROM users WHERE id = ?`, d.id);
    return demos.length;
  });

  // 强制重建图谱，让 roles/skills/关系的改动也生效
  const report = seedAll(true);

  return NextResponse.json({
    ok: true,
    removedDemoUsers: removed,
    seed: report,
    note: "演示账号已重置为初始状态，真实注册账号未受影响",
  });
}
