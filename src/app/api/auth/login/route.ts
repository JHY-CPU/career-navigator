/** 登录：POST /api/auth/login  { email, password } */
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/lib/db/migrate";
import { one } from "@/lib/db/query";
import { verifyPassword } from "@/lib/auth/crypto";
import { setSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  ensureDb();

  const raw = await request.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "请填写邮箱与口令" },
      { status: 400 }
    );
  }

  const user = one<{
    id: string;
    display_name: string;
    password_hash: string | null;
    is_demo: number;
  }>(
    `SELECT id, display_name, password_hash, is_demo FROM users WHERE email = ?`,
    parsed.data.email
  );

  // 统一错误文案，不透露邮箱是否存在（避免账号枚举）
  const invalid = () =>
    NextResponse.json({ ok: false, error: "邮箱或口令不正确" }, { status: 401 });

  if (!user || !user.password_hash) return invalid();
  if (!(await verifyPassword(parsed.data.password, user.password_hash))) {
    return invalid();
  }

  await setSessionCookie(user.id);

  return NextResponse.json({
    ok: true,
    user: {
      id: user.id,
      displayName: user.display_name,
      isDemo: user.is_demo === 1,
    },
  });
}
