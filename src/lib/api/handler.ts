/**
 * Route Handler 公共封装
 *
 * 统一处理：登录校验、授权拦截、参数校验、错误转 HTTP 状态。
 * 避免每个接口重复写 try/catch，也保证错误响应格式一致。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/lib/db/migrate";
import {
  requireUser,
  UnauthorizedError,
  type CurrentUser,
} from "@/lib/auth/session";
import { ConsentRequiredError } from "@/lib/privacy/consent";
import { logError } from "@/lib/log";

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json(
      { ok: false, error: "未登录", code: "UNAUTHORIZED" },
      { status: 401 }
    );
  }
  if (err instanceof ConsentRequiredError) {
    return NextResponse.json(
      {
        ok: false,
        error: err.message,
        code: "CONSENT_REQUIRED",
        scope: err.scope,
      },
      { status: 403 }
    );
  }
  if (err instanceof z.ZodError) {
    return NextResponse.json(
      {
        ok: false,
        error: err.issues[0]?.message ?? "参数不合法",
        code: "INVALID_INPUT",
        issues: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400 }
    );
  }

  const message = err instanceof Error ? err.message : "服务异常";
  // 开发期把真实错误带出去便于排查；生产环境不泄露内部细节
  const isProd = process.env.NODE_ENV === "production";
  // 生产环境对外只说「服务异常」，真实原因必须留在服务端日志里，
  // 否则线上 500 无从排查。日志只加在兜底分支：
  // 401 / 403 / 400 是预期内的业务分支，打日志只会淹没真实故障。
  logError("api.handler", err, { status: 500, production: isProd });
  return NextResponse.json(
    {
      ok: false,
      error: isProd ? "服务异常" : message,
      code: "INTERNAL",
    },
    { status: 500 }
  );
}

/** 需要登录的 GET 处理器 */
export function authed<T>(
  fn: (user: CurrentUser) => Promise<T> | T
): () => Promise<NextResponse> {
  return async () => {
    try {
      ensureDb();
      const user = await requireUser();
      return NextResponse.json(await fn(user));
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/**
 * 需要登录、但返回非 JSON 响应的处理器
 *
 * 用于文件下载这类要自己控制 Content-Type 与 Content-Disposition 的接口。
 * 错误路径仍然走 errorResponse 返回 JSON——下载失败时给一段 JSON 错误
 * 比给一个坏文件好排查。
 */
export function authedRaw(
  fn: (user: CurrentUser) => Promise<Response> | Response
): () => Promise<Response> {
  return async () => {
    try {
      ensureDb();
      const user = await requireUser();
      return await fn(user);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** 需要登录 + 请求体校验的写处理器 */
export function authedBody<S extends z.ZodType, T>(
  schema: S,
  fn: (input: z.infer<S>, user: CurrentUser) => Promise<T> | T
): (request: Request) => Promise<NextResponse> {
  return async (request: Request) => {
    try {
      ensureDb();
      const user = await requireUser();
      const raw = await request.json().catch(() => ({}));
      const input = schema.parse(raw);
      return NextResponse.json(await fn(input, user));
    } catch (err) {
      return errorResponse(err);
    }
  };
}
