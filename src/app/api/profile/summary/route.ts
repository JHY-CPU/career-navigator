/** 画像摘要：GET /api/profile/summary */
import { NextResponse } from "next/server";
import { ensureDb } from "@/lib/db/migrate";
import { requireUser, UnauthorizedError } from "@/lib/auth/session";
import { profileSummary } from "@/lib/domain/profile";
import { all, one, parseJson } from "@/lib/db/query";
import { DIMENSIONS } from "@/lib/domain/dimensions";
import { logError } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  ensureDb();
  try {
    const user = await requireUser();
    const summary = profileSummary(user.id);

    const profileRow = one<{
      stage: string | null;
      city: string | null;
      target_note: string | null;
      constraints: string | null;
      interests: string | null;
    }>(
      `SELECT stage, city, target_note, constraints, interests
       FROM profiles WHERE user_id = ?`,
      user.id
    );

    // 首个快照作为「今昔对比」的基线
    const baseline = one<{ label: string; radar: string; created_at: string }>(
      `SELECT label, radar, created_at FROM profile_snapshots
       WHERE user_id = ? ORDER BY created_at ASC LIMIT 1`,
      user.id
    );

    const checkinCount =
      one<{ c: number }>(
        `SELECT COUNT(*) AS c FROM checkins WHERE user_id = ?`,
        user.id
      )?.c ?? 0;

    const taskStats = all<{ status: string; c: number }>(
      `SELECT status, COUNT(*) AS c FROM tasks WHERE user_id = ? GROUP BY status`,
      user.id
    );

    return NextResponse.json({
      user: { displayName: user.displayName, isDemo: user.isDemo },
      dimensions: DIMENSIONS,
      ...summary,
      baseline: baseline
        ? {
            label: baseline.label,
            radar: parseJson<Record<string, number>>(baseline.radar, {}),
            createdAt: baseline.created_at,
          }
        : null,
      profile: profileRow
        ? {
            stage: profileRow.stage,
            city: profileRow.city,
            targetNote: profileRow.target_note,
            constraints: parseJson<Record<string, unknown>>(
              profileRow.constraints,
              {}
            ),
            interests: parseJson<Record<string, number>>(
              profileRow.interests,
              {}
            ),
          }
        : null,
      activity: {
        checkins: checkinCount,
        tasks: Object.fromEntries(taskStats.map((t) => [t.status, t.c])),
      },
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json(
        { ok: false, code: "UNAUTHORIZED", error: "未登录" },
        { status: 401 }
      );
    }
    // 统一错误信封：{ ok, code, error }。成功负载保持原结构不动，
    // 前端与小程序的取值路径不受影响
    // 本路由自带 try/catch 绕过 handler 兜底，这里补一条服务端日志，
    // 否则线上 500 只返回「服务异常」而无从排查
    logError("api.profile.summary", err, { status: 500 });
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL",
        error: err instanceof Error ? err.message : "服务异常",
      },
      { status: 500 }
    );
  }
}
