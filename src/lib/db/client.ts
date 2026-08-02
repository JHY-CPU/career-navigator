/**
 * 数据库连接（Node 22 内置 node:sqlite，零原生编译依赖）
 *
 * 选型说明：不用 Prisma / Drizzle，因为二者在 SQLite 下都要经过
 * better-sqlite3 这个需要 node-gyp 本地编译的原生模块，Windows 上
 * 没装 VS Build Tools 会直接安装失败。内置模块零风险。
 */
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

// node:sqlite 目前会打一条 ExperimentalWarning。只过滤这一条，
// 其余警告照常输出，避免掩盖真实问题。
const originalEmitWarning = process.emitWarning;
process.emitWarning = function patched(
  warning: string | Error,
  ...rest: unknown[]
) {
  const type =
    typeof rest[0] === "string"
      ? rest[0]
      : (rest[0] as { type?: string } | undefined)?.type;
  const message = typeof warning === "string" ? warning : warning?.message ?? "";
  if (type === "ExperimentalWarning" && /SQLite/i.test(message)) return;
  return (originalEmitWarning as typeof process.emitWarning).call(
    process,
    warning as never,
    ...(rest as never[])
  );
} as typeof process.emitWarning;

const DB_DIR = path.join(process.cwd(), "data");
const DB_PATH = process.env.DATABASE_PATH ?? path.join(DB_DIR, "app.db");

function open(): DatabaseSync {
  if (DB_PATH !== ":memory:") {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  // WAL 提升并发读性能；外键约束默认关闭，必须显式打开。
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  return db;
}

// dev 模式下 Next 会热重载模块，若每次都新开连接会耗尽句柄。
// 挂到 globalThis 上复用同一个连接。
const globalForDb = globalThis as unknown as { __careerDb?: DatabaseSync };

export const db: DatabaseSync = globalForDb.__careerDb ?? open();

if (process.env.NODE_ENV !== "production") {
  globalForDb.__careerDb = db;
}

export { DB_PATH };
