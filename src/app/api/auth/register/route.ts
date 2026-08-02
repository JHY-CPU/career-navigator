/** 注册：POST /api/auth/register  { email, password, displayName } */
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/lib/db/migrate";
import { one, run, newId, nowIso } from "@/lib/db/query";
import { hashPassword } from "@/lib/auth/crypto";
import { setSessionCookie } from "@/lib/auth/session";
import { seedAll } from "@/lib/seed";
import { setConsent, type ConsentScope } from "@/lib/privacy/consent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  email: z.string().email("邮箱格式不正确"),
  password: z.string().min(8, "口令至少 8 位"),
  displayName: z.string().min(1, "请填写称呼").max(30),
  /** 注册页勾选的授权项。profile 是必需的，不勾无法注册 */
  consents: z
    .object({
      profile: z.literal(true, {
        message: "需同意存储职业画像才能使用本系统",
      }),
      llm_processing: z.boolean().default(false),
      third_party: z.boolean().default(false),
      analytics: z.boolean().default(false),
    })
    .default({
      profile: true,
      llm_processing: false,
      third_party: false,
      analytics: false,
    }),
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
  const { email, password, displayName, consents } = parsed.data;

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

  // 按注册页实际勾选的项落授权记录。之前漏了这一步，导致新用户
  // 所有写操作都被授权闸门 403 拦掉。
  for (const [scope, granted] of Object.entries(consents)) {
    setConsent(uid, scope as ConsentScope, granted);
  }

  await setSessionCookie(uid);

  return NextResponse.json({
    ok: true,
    user: { id: uid, email, displayName, isDemo: false },
    /** 新用户需要先走隐私授权与 onboarding */
    next: "/onboarding",
  });
}
