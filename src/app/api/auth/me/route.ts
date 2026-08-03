/** 当前用户：GET /api/auth/me；退出：DELETE /api/auth/me */
import { NextResponse } from "next/server";
import { ensureDb } from "@/lib/db/migrate";
import { currentUser, clearSessionCookie } from "@/lib/auth/session";
import { one } from "@/lib/db/query";
import { getConsents } from "@/lib/privacy/consent";
import { llmStatus } from "@/lib/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  ensureDb();
  const user = await currentUser();

  if (!user) {
    return NextResponse.json({ authenticated: false, llm: llmStatus() });
  }

  const profile = one<{
    stage: string | null;
    city: string | null;
    target_role_id: string | null;
    completeness: number;
  }>(
    `SELECT stage, city, target_role_id, completeness FROM profiles WHERE user_id = ?`,
    user.id
  );

  const targetRole = profile?.target_role_id
    ? one<{ name: string }>(`SELECT name FROM roles WHERE id = ?`, profile.target_role_id)
    : undefined;

  // 直接复用 getConsents。这里原来自己写了一份「取最新授权」的查询，
  // 是第二份实现，同样有时间戳相同返回多行的问题。
  // 授权判定只应有一个来源——它决定接口能不能调模型。
  const consents = getConsents(user.id);

  return NextResponse.json({
    authenticated: true,
    user,
    profile: profile
      ? {
          stage: profile.stage,
          city: profile.city,
          targetRoleId: profile.target_role_id,
          targetRoleName: targetRole?.name ?? null,
          completeness: profile.completeness,
        }
      : null,
    consents,
    llm: llmStatus(),
  });
}

export async function DELETE() {
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
