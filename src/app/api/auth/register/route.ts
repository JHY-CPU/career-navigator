/** 注册：POST /api/auth/register  { email, password, displayName } */
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/lib/db/migrate";
import { one, run, newId, nowIso } from "@/lib/db/query";
import { hashPassword } from "@/lib/auth/crypto";
import { setSessionCookie } from "@/lib/auth/session";
import { seedAll } from "@/lib/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  email: z.string().email("邮箱格式不正确"),
  password: z.string().min(8, "口令至少 8 位"),
  displayName: z.string().min(1, "请填写称呼").max(30),
});

export async function POST(request: Request) {
  ensureDb();
  // 保证图谱数据就绪，新用户才能做画像与路径
  seedAll();

  const raw = await request.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "参数不合法" },
      { status: 400 }
    );
  }
  const { email, password, displayName } = parsed.data;

  const exists = one<{ id: string }>(`SELECT id FROM users WHERE email = ?`, email);
  if (exists) {
    return NextResponse.json(
      { ok: false, error: "该邮箱已注册" },
      { status: 409 }
    );
  }

  const uid = newId("u");
  const ts = nowIso();
  run(
    `INSERT INTO users
      (id, email, display_name, password_hash, is_demo, companion_persona,
       created_at, updated_at)
     VALUES (?,?,?,?,0,'coach',?,?)`,
    uid, email, displayName, await hashPassword(password), ts, ts
  );

  // 建一条空画像，onboarding 逐步填充
  run(
    `INSERT INTO profiles (user_id, completeness, created_at, updated_at)
     VALUES (?,0,?,?)`,
    uid, ts, ts
  );

  await setSessionCookie(uid);

  return NextResponse.json({
    ok: true,
    user: { id: uid, email, displayName, isDemo: false },
    /** 新用户需要先走隐私授权与 onboarding */
    next: "/onboarding",
  });
}
