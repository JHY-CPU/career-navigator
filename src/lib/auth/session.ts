/**
 * 会话读写（Next 16：cookies() 已是异步 API）
 */
import { cookies } from "next/headers";
import { signSession, verifySession } from "./crypto";
import { one } from "@/lib/db/query";

export const SESSION_COOKIE = "cn_session";

export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  isDemo: boolean;
  companionPersona: string;
}

/** 写入会话 Cookie */
export async function setSessionCookie(userId: string): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, signSession(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 30 * 24 * 3600,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

/** 取当前登录用户，未登录返回 null */
export async function currentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  const payload = verifySession(jar.get(SESSION_COOKIE)?.value);
  if (!payload) return null;

  const row = one<{
    id: string;
    email: string;
    display_name: string;
    is_demo: number;
    companion_persona: string;
  }>(
    `SELECT id, email, display_name, is_demo, companion_persona
     FROM users WHERE id = ?`,
    payload.uid
  );
  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    isDemo: row.is_demo === 1,
    companionPersona: row.companion_persona,
  };
}

/** 在 Route Handler 里要求登录。未登录时抛出，由调用方转 401 */
export class UnauthorizedError extends Error {
  constructor() {
    super("未登录");
    this.name = "UnauthorizedError";
  }
}

export async function requireUser(): Promise<CurrentUser> {
  const u = await currentUser();
  if (!u) throw new UnauthorizedError();
  return u;
}
