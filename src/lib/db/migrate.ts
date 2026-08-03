/**
 * 建表与迁移
 *
 * 策略：DDL 全部写成 IF NOT EXISTS，幂等，每次启动跑一遍即可，
 * 不引入迁移版本管理的复杂度。schema_version 表留作后续演进的锚点。
 */
import { db } from "./client";
import { CORE_SCHEMA } from "./schema-core";
import { GRAPH_SCHEMA } from "./schema-graph";
import { EVIDENCE_SCHEMA } from "./schema-evidence";

export const SCHEMA_VERSION = 1;

let initialized = false;

export function migrate(): { version: number; tables: number } {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      version    INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  db.exec(CORE_SCHEMA);
  db.exec(GRAPH_SCHEMA);
  db.exec(EVIDENCE_SCHEMA);

  db.prepare(
    `INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (?, ?)`
  ).run(SCHEMA_VERSION, new Date().toISOString());

  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
    )
    .get() as { n: number };

  initialized = true;
  return { version: SCHEMA_VERSION, tables: row.n };
}

/**
 * 所有数据访问的入口都先调它。首次调用建表，之后是空操作。
 * 这样无论从哪个 Route Handler 进来，数据库都保证就绪。
 */
export function ensureDb(): void {
  if (initialized) return;
  migrate();
}
