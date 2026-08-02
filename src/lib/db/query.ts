/**
 * 极薄的类型化查询层
 *
 * 不用 ORM，所以这里补上 ORM 最有价值的两点：泛型返回类型 + 事务封装。
 * SQL 一律参数化绑定，杜绝拼接注入。
 */
import type { SQLInputValue } from "node:sqlite";
import { db } from "./client";
import { ensureDb } from "./migrate";

export type Param = SQLInputValue;

/** 查多行 */
export function all<T>(sql: string, ...params: Param[]): T[] {
  ensureDb();
  return db.prepare(sql).all(...params) as T[];
}

/** 查一行，无结果返回 undefined */
export function one<T>(sql: string, ...params: Param[]): T | undefined {
  ensureDb();
  return db.prepare(sql).get(...params) as T | undefined;
}

/** 写入，返回受影响行数与自增 id */
export function run(
  sql: string,
  ...params: Param[]
): { changes: number; lastInsertRowid: number | bigint } {
  ensureDb();
  const r = db.prepare(sql).run(...params);
  return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
}

/** 取单个标量值 */
export function scalar<T>(sql: string, ...params: Param[]): T | undefined {
  const row = one<Record<string, unknown>>(sql, ...params);
  if (!row) return undefined;
  return Object.values(row)[0] as T;
}

/**
 * 事务。node:sqlite 没有内置事务包装，手动管理。
 * 嵌套调用时复用外层事务（用 SAVEPOINT 会更严谨，但本项目无嵌套需求）。
 */
let inTx = false;

export function tx<T>(fn: () => T): T {
  ensureDb();
  if (inTx) return fn();
  inTx = true;
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  } finally {
    inTx = false;
  }
}

/** JSON 列的安全解析：坏数据不应导致整个接口 500 */
export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** 统一的 ID 生成：短、可读、无需额外依赖 */
export function newId(prefix = ""): string {
  const rnd = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return prefix ? `${prefix}_${rnd}` : rnd;
}

export function nowIso(): string {
  return new Date().toISOString();
}
