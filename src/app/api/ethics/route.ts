/**
 * 伦理与隐私
 *   GET  /api/ethics   审计日志、授权历史、使用统计、字段用途说明
 *   POST /api/ethics   运行偏见自检 / 导出数据 / 删除数据
 */
import { z } from "zod";
import { authed, authedBody } from "@/lib/api/handler";
import { runBiasCheck, auditLog, auditSummary, FLIP_CASES } from "@/lib/ethics/bias-check";
import {
  exportUserData,
  deleteUserData,
  usageStats,
  USER_DATA_TABLES,
} from "@/lib/ethics/data-rights";
import { CONSENT_SCOPES, getConsents, consentHistory } from "@/lib/privacy/consent";
import { llmStatus } from "@/lib/llm";
import { integrationStatus } from "@/lib/integrations";
import { clearSessionCookie } from "@/lib/auth/session";
import { PII_KINDS_DOC } from "@/lib/privacy/mask";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed((user) => ({
  ok: true,
  llm: llmStatus(),
  integrations: integrationStatus(),
  consents: {
    scopes: Object.values(CONSENT_SCOPES),
    granted: getConsents(user.id),
    history: consentHistory(user.id).map((h) => ({
      scope: h.scope,
      scopeLabel:
        CONSENT_SCOPES[h.scope as keyof typeof CONSENT_SCOPES]?.label ?? h.scope,
      granted: h.granted === 1,
      at: h.created_at,
    })),
  },
  audit: {
    summary: auditSummary(user.id),
    recent: auditLog(user.id, 60),
  },
  usage: usageStats(user.id),
  dataTables: USER_DATA_TABLES,
  piiKinds: PII_KINDS_DOC,
  flipCases: FLIP_CASES,
}));

const BodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("bias_check") }),
  z.object({ action: z.literal("export") }),
  z.object({
    action: z.literal("delete_all"),
    // 要求用户手打确认词，防误触
    confirm: z.literal("删除我的全部数据", {
      message: "请准确输入确认文字",
    }),
  }),
]);

export const POST = authedBody(BodySchema, async (input, user) => {
  if (input.action === "bias_check") {
    return { ok: true, report: runBiasCheck(user.id) };
  }

  if (input.action === "export") {
    return { ok: true, bundle: exportUserData(user.id) };
  }

  // delete_all
  const result = deleteUserData(user.id);
  await clearSessionCookie();
  return {
    ok: true,
    result,
    note: result.verifiedEmpty
      ? "全部数据已删除，并已回查确认数据库中无残留。会话也已失效。"
      : "删除后回查发现残留，请联系开发者。",
  };
});
