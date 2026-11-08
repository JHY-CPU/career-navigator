/**
 * 服务端结构化日志
 *
 * 不引 pino / winston：本项目只在 Route Handler 的兜底分支打日志，
 * 一个 JSON.stringify 足够，多一个依赖只是多一处供应链风险。
 *
 * 输出单行 JSON，便于被日志采集器（Docker / journald / 云日志）按行切分解析。
 * 不打印用户输入原文——日志本身也是数据泄露面。
 */
import { inspect } from "node:util";

/** 元数据值收敛成可序列化的形态，避免循环引用把日志本身搞崩 */
function normalizeMeta(
  meta: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      out[key] = value;
    } else if (value instanceof Error) {
      out[key] = { name: value.name, message: value.message };
    } else {
      out[key] = inspect(value, { depth: 2, breakLength: Infinity });
    }
  }
  return out;
}

/** 记录一条错误级日志 */
export function logError(
  scope: string,
  err: unknown,
  meta?: Record<string, unknown>
): void {
  const isError = err instanceof Error;
  const entry = {
    level: "error",
    time: new Date().toISOString(),
    scope,
    message: isError ? err.message : String(err),
    name: isError ? err.name : undefined,
    stack: isError ? err.stack : undefined,
    meta: normalizeMeta(meta),
  };
  console.error(JSON.stringify(entry));
}

/** 记录一条信息级日志，用于关键路径的可观测性（可选调用） */
export function logInfo(
  scope: string,
  message: string,
  meta?: Record<string, unknown>
): void {
  const entry = {
    level: "info",
    time: new Date().toISOString(),
    scope,
    message,
    meta: normalizeMeta(meta),
  };
  console.log(JSON.stringify(entry));
}
