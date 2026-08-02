/**
 * 一键演示登录：POST /api/auth/demo  { persona: "student" | "newgrad" | "shifter" }
 *
 * 首次调用会自动建表并写入种子数据，所以全新克隆的仓库
 * 装完依赖就能直接演示，不需要任何初始化命令。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDb } from "@/lib/db/migrate";
import { one } from "@/lib/db/query";
import { seedAll } from "@/lib/seed";
import { PERSONA_SEEDS } from "@/lib/seed/personas";
import { setSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  persona: z.enum(["student", "newgrad", "shifter"]).default("newgrad"),
});

export async function POST(request: Request) {
  ensureDb();

  const raw = await request.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "persona 参数不合法" },
      { status: 400 }
    );
  }

  const report = seedAll();
  const persona = PERSONA_SEEDS.find((p) => p.key === parsed.data.persona);
  if (!persona) {
    return NextResponse.json({ ok: false, error: "人设不存在" }, { status: 404 });
  }

  const user = one<{ id: string; display_name: string }>(
    `SELECT id, display_name FROM users WHERE email = ?`,
    persona.email
  );
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "演示账号初始化失败" },
      { status: 500 }
    );
  }

  await setSessionCookie(user.id);

  return NextResponse.json({
    ok: true,
    user: {
      id: user.id,
      displayName: user.display_name,
      tagline: persona.tagline,
      persona: persona.key,
    },
    seed: report,
  });
}

/** GET 返回可选人设列表，供登录页渲染卡片 */
export async function GET() {
  return NextResponse.json({
    personas: PERSONA_SEEDS.map((p) => ({
      key: p.key,
      displayName: p.displayName,
      tagline: p.tagline,
      stage: p.stage,
      city: p.city,
      targetNote: p.targetNote,
      companionPersona: p.companionPersona,
    })),
  });
}
