/** 当前用户：GET /api/auth/me；退出：DELETE /api/auth/me */
import { NextResponse } from "next/server";
import { ensureDb } from "@/lib/db/migrate";
import { currentUser, clearSessionCookie } from "@/lib/auth/session";
import { one, all } from "@/lib/db/query";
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

  // 每个 scope 取最新一条记录（授权可撤回，所以要看最后一次表态）
  const consents: Record<string, boolean> = {};
  for (const row of all<{ scope: string; granted: number }>(
    `SELECT scope, granted FROM consents
     WHERE user_id = ?
       AND created_at = (
         SELECT MAX(created_at) FROM consents c2
         WHERE c2.user_id = consents.user_id AND c2.scope = consents.scope
       )`,
    user.id
  )) {
    consents[row.scope] = row.granted === 1;
  }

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
