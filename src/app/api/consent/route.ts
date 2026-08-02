/**
 * 隐私授权
 *   GET  /api/consent  当前授权状态与说明
 *   POST /api/consent  更新授权（可撤回）
 */
import { z } from "zod";
import { authed, authedBody } from "@/lib/api/handler";
import {
  CONSENT_SCOPES,
  CONSENT_VERSION,
  getConsents,
  setConsent,
  consentHistory,
} from "@/lib/privacy/consent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed((user) => ({
  ok: true,
  version: CONSENT_VERSION,
  scopes: Object.values(CONSENT_SCOPES),
  granted: getConsents(user.id),
  history: consentHistory(user.id).map((h) => ({
    scope: h.scope,
    scopeLabel:
      CONSENT_SCOPES[h.scope as keyof typeof CONSENT_SCOPES]?.label ?? h.scope,
    granted: h.granted === 1,
    version: h.version,
    at: h.created_at,
  })),
}));

const BodySchema = z.object({
  updates: z
    .array(
      z.object({
        scope: z.enum(["profile", "llm_processing", "third_party", "analytics"]),
        granted: z.boolean(),
      })
    )
    .min(1),
});

export const POST = authedBody(BodySchema, ({ updates }, user) => {
  const applied: string[] = [];
  const rejected: string[] = [];

  for (const u of updates) {
    const scope = CONSENT_SCOPES[u.scope];
    // 必需授权不允许撤回，否则系统无法工作。要退出应该走「删除全部数据」
    if (scope.required && !u.granted) {
      rejected.push(
        `「${scope.label}」是系统运行的必要授权，无法单独撤回。如需终止使用请在隐私页删除全部数据。`
      );
      continue;
    }
    setConsent(user.id, u.scope, u.granted);
    applied.push(`${scope.label} → ${u.granted ? "已授权" : "已撤回"}`);
  }

  return { ok: rejected.length === 0, applied, rejected, granted: getConsents(user.id) };
});
