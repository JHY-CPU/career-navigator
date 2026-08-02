/**
 * 隐私授权
 *
 * 分用途独立授权、可随时撤回，每次表态都留一条新记录而不是改旧记录，
 * 这样授权历史可追溯（符合个人信息保护的可审计要求）。
 *
 * 关键约束：llm_processing 未授权时，系统拒绝调用第三方模型，
 * 只提供不依赖模型的功能（图谱查询、雷达图、任务管理）。
 * 这不是提示，是硬性拦截。
 */
import { all, run, newId, nowIso } from "@/lib/db/query";

export const CONSENT_SCOPES = {
  profile: {
    key: "profile",
    label: "存储职业画像",
    required: true,
    desc: "把你填写的教育、经历、技能等信息存到本机数据库，用于生成画像与路径",
    consequence: "不授权则无法使用本系统的任何个性化功能",
  },
  llm_processing: {
    key: "llm_processing",
    label: "交由大模型处理（脱敏后）",
    required: false,
    desc: "为生成路径与建议，画像信息会在脱敏后发送给大模型。姓名、手机号、身份证、邮箱等会被替换为占位符",
    consequence: "不授权仍可使用图谱分析、雷达图与任务管理，但无法生成个性化路径与对话",
  },
  third_party: {
    key: "third_party",
    label: "对接第三方学习/招聘平台",
    required: false,
    desc: "按你的技能缺口去查询课程与岗位。只传技能关键词与城市，不传个人身份信息",
    consequence: "不授权则只展示本地样本数据",
  },
  analytics: {
    key: "analytics",
    label: "本机使用统计",
    required: false,
    desc: "记录功能使用情况以生成你自己的成长报告。数据仅存本机，不外传",
    consequence: "不授权则周复盘中的部分统计不可用",
  },
} as const;

export type ConsentScope = keyof typeof CONSENT_SCOPES;

export const CONSENT_VERSION = "v1";

/** 取每个 scope 的最新表态 */
export function getConsents(userId: string): Record<string, boolean> {
  const rows = all<{ scope: string; granted: number }>(
    `SELECT c.scope, c.granted
     FROM consents c
     INNER JOIN (
       SELECT scope, MAX(created_at) AS mx
       FROM consents WHERE user_id = ? GROUP BY scope
     ) latest ON latest.scope = c.scope AND latest.mx = c.created_at
     WHERE c.user_id = ?`,
    userId,
    userId
  );
  const out: Record<string, boolean> = {};
  for (const r of rows) out[r.scope] = r.granted === 1;
  return out;
}

export function hasConsent(userId: string, scope: ConsentScope): boolean {
  return getConsents(userId)[scope] === true;
}

/** 记录一次授权表态（追加而非更新，保留历史） */
export function setConsent(
  userId: string,
  scope: ConsentScope,
  granted: boolean
): void {
  run(
    `INSERT INTO consents (id, user_id, scope, granted, version, created_at)
     VALUES (?,?,?,?,?,?)`,
    newId("cs"),
    userId,
    scope,
    granted ? 1 : 0,
    CONSENT_VERSION,
    nowIso()
  );
}

/** 完整授权历史，伦理面板展示 */
export function consentHistory(userId: string) {
  return all<{
    scope: string;
    granted: number;
    version: string;
    created_at: string;
  }>(
    `SELECT scope, granted, version, created_at FROM consents
     WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
    userId
  );
}

export class ConsentRequiredError extends Error {
  constructor(readonly scope: ConsentScope) {
    super(
      `此功能需要「${CONSENT_SCOPES[scope].label}」授权。${CONSENT_SCOPES[scope].consequence}`
    );
    this.name = "ConsentRequiredError";
  }
}

/** 在需要模型的接口开头调用，未授权直接拦截 */
export function requireConsent(userId: string, scope: ConsentScope): void {
  if (!hasConsent(userId, scope)) throw new ConsentRequiredError(scope);
}
