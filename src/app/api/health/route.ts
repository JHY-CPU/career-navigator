/**
 * 健康自检端点：GET /api/health
 *
 * 用途：确认数据库建表、外键约束、事务、中文编码在真实运行时下都正常。
 * 演示时也可以直接打开这个地址证明系统底座是通的。
 */
import { NextResponse } from "next/server";
import { migrate } from "@/lib/db/migrate";
import { all, one, run, tx, newId, nowIso } from "@/lib/db/query";

// node:sqlite 只能在 Node 运行时用，不能跑在 Edge 上。
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  try {
    const m = migrate();

    const tables = all<{ name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name`
    ).map((t) => t.name);

    // 冒烟：中文写入 + 外键约束 + 事务回滚
    const probeEmail = `__probe_${newId()}@local`;
    const uid = newId("u");
    run(
      `INSERT INTO users (id, email, display_name, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
      uid,
      probeEmail,
      "张同学·探针",
      nowIso(),
      nowIso()
    );
    const cnRead =
      one<{ display_name: string }>(
        `SELECT display_name FROM users WHERE id = ?`,
        uid
      )?.display_name ?? "";

    let fkEnforced = false;
    try {
      run(
        `INSERT INTO profiles (user_id, completeness, created_at, updated_at)
         VALUES (?, 0, ?, ?)`,
        "__nonexistent__",
        nowIso(),
        nowIso()
      );
    } catch {
      fkEnforced = true;
    }

    let txRollback = false;
    const rbEmail = `__rb_${newId()}@local`;
    try {
      tx(() => {
        run(
          `INSERT INTO users (id, email, display_name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
          newId("u"),
          rbEmail,
          "回滚探针",
          nowIso(),
          nowIso()
        );
        throw new Error("intentional rollback");
      });
    } catch {
      txRollback =
        all<{ c: number }>(`SELECT COUNT(*) AS c FROM users WHERE email = ?`, rbEmail)[0]
          .c === 0;
    }

    // 清理探针数据，不污染真实库
    run(`DELETE FROM users WHERE id = ?`, uid);

    return NextResponse.json({
      ok: true,
      schemaVersion: m.version,
      tableCount: tables.length,
      tables,
      checks: {
        chineseRoundTrip: cnRead === "张同学·探针",
        foreignKeysEnforced: fkEnforced,
        transactionRollback: txRollback,
      },
      elapsedMs: Date.now() - started,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        elapsedMs: Date.now() - started,
      },
      { status: 500 }
    );
  }
}
