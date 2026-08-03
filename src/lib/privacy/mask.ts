/**
 * PII 脱敏管道
 *
 * 原则：任何离开本机发往第三方模型的文本，都先过一遍这里。
 * 用可逆占位符替换，模型返回后再还原，这样既不泄露原文，
 * 又不影响对话连贯性（模型看到的是「张同学」这类稳定指代）。
 *
 * 已知局限：中文姓名无法靠正则可靠识别，因此采用
 * 「已知值替换 + 结构化模式匹配」双策略，而不声称能识别任意姓名。
 */

export type PiiKind =
  | "name"
  | "phone"
  | "id_card"
  | "email"
  | "bank_card"
  | "address"
  | "url"
  | "wechat";

export interface MaskResult {
  text: string;
  /** 占位符 → 原文，用于还原 */
  map: Record<string, string>;
  /** 命中的 PII 类型与次数，供审计与伦理面板展示 */
  hits: Partial<Record<PiiKind, number>>;
}

interface Pattern {
  kind: PiiKind;
  re: RegExp;
  /** 替换为占位时保留的可读后缀，如手机号保留后 4 位便于用户自己核对 */
  hint?: (m: string) => string;
}

const PATTERNS: Pattern[] = [
  // 身份证：18 位，末位可能是 X
  { kind: "id_card", re: /\b\d{17}[\dXx]\b/g },
  // 中国大陆手机号
  {
    kind: "phone",
    re: /\b1[3-9]\d{9}\b/g,
    hint: (m) => `尾号${m.slice(-4)}`,
  },
  // 银行卡：16-19 位连续数字
  { kind: "bank_card", re: /\b\d{16,19}\b/g },
  { kind: "email", re: /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g },
  // 微信号/QQ 号这类账号标识
  {
    kind: "wechat",
    re: /(?:微信|wechat|weixin|qq)\s*[:：]?\s*([A-Za-z][\w-]{5,19}|\d{5,11})/gi,
  },
  { kind: "url", re: /https?:\/\/[^\s，。；）)]+/g },
  // 详细住址：省市区 + 门牌
  {
    kind: "address",
    re: /[一-龥]{2,8}(?:省|自治区)?[一-龥]{2,8}(?:市|自治州)[一-龥]{2,8}(?:区|县)[一-龥\d]{2,20}(?:号|室|栋|单元)/g,
  },
];

/** 用户档案里的已知敏感值，精确替换（比正则可靠） */
export interface KnownPii {
  name?: string;
  phone?: string;
  email?: string;
}

export function mask(input: string, known?: KnownPii): MaskResult {
  if (!input) return { text: "", map: {}, hits: {} };

  let text = input;
  const map: Record<string, string> = {};
  const hits: Partial<Record<PiiKind, number>> = {};
  const counters: Partial<Record<PiiKind, number>> = {};

  const nextToken = (kind: PiiKind, hint?: string) => {
    counters[kind] = (counters[kind] ?? 0) + 1;
    const suffix = hint ? `·${hint}` : "";
    return `[${kindLabel(kind)}${counters[kind]}${suffix}]`;
  };

  const replaceAll = (needle: string, kind: PiiKind, hint?: string) => {
    if (!needle) return;
    // 同一原文复用同一占位符，保持上下文一致
    const existing = Object.entries(map).find(([, v]) => v === needle);
    const token = existing ? existing[0] : nextToken(kind, hint);
    if (!existing) map[token] = needle;
    const before = text;
    text = text.split(needle).join(token);
    if (text !== before) hits[kind] = (hits[kind] ?? 0) + 1;
  };

  // 1) 已知值优先（姓名只能靠这一步）
  if (known?.name && known.name.length >= 2) replaceAll(known.name, "name");
  if (known?.phone) {
    replaceAll(known.phone, "phone", `尾号${known.phone.slice(-4)}`);
  }
  if (known?.email) replaceAll(known.email, "email");

  // 2) 结构化模式
  for (const p of PATTERNS) {
    text = text.replace(p.re, (m) => {
      const existing = Object.entries(map).find(([, v]) => v === m);
      if (existing) return existing[0];
      const token = nextToken(p.kind, p.hint?.(m));
      map[token] = m;
      hits[p.kind] = (hits[p.kind] ?? 0) + 1;
      return token;
    });
  }

  return { text, map, hits };
}

/** 把模型返回里的占位符还原成原文 */
export function unmask(text: string, map: Record<string, string>): string {
  if (!text) return text;
  let out = text;
  // 长 token 先替换，避免 [手机1] 与 [手机10] 互相干扰
  for (const token of Object.keys(map).sort((a, b) => b.length - a.length)) {
    out = out.split(token).join(map[token]);
  }
  return out;
}

function kindLabel(kind: PiiKind): string {
  const labels: Record<PiiKind, string> = {
    name: "姓名",
    phone: "手机",
    id_card: "身份证",
    email: "邮箱",
    bank_card: "银行卡",
    address: "地址",
    url: "链接",
    wechat: "账号",
  };
  return labels[kind];
}

/** 汇总命中总数，审计日志用 */
export function totalHits(hits: Partial<Record<PiiKind, number>>): number {
  return Object.values(hits).reduce((a, b) => a + (b ?? 0), 0);
}

/**
 * 脱敏能力说明，供伦理面板展示
 *
 * 如实写出局限而不夸大：中文姓名无法靠正则可靠识别，
 * 这里只能替换档案里的已知姓名。声称能识别任意姓名是不诚实的。
 */
export const PII_KINDS_DOC: Array<{
  kind: PiiKind;
  label: string;
  method: string;
  reliable: boolean;
  note?: string;
}> = [
  {
    kind: "id_card",
    label: "身份证号",
    method: "18 位数字（末位可为 X）模式匹配",
    reliable: true,
  },
  {
    kind: "phone",
    label: "手机号",
    method: "中国大陆 11 位号段模式匹配，占位符保留后 4 位便于你自己核对",
    reliable: true,
  },
  {
    kind: "bank_card",
    label: "银行卡号",
    method: "16-19 位连续数字模式匹配",
    reliable: true,
  },
  {
    kind: "email",
    label: "邮箱",
    method: "标准邮箱格式匹配",
    reliable: true,
  },
  {
    kind: "name",
    label: "姓名",
    method: "替换档案中已登记的姓名（精确匹配）",
    reliable: false,
    note:
      "中文姓名无法靠正则可靠识别。系统只能替换你在档案里填过的姓名，" +
      "如果你在对话里提到其他人的姓名，不会被自动脱敏——这一点如实告知，不夸大能力。",
  },
  {
    kind: "wechat",
    label: "微信/QQ 账号",
    method: "「微信:」「QQ:」等前缀后的账号串匹配",
    reliable: false,
    note: "需要有明确的前缀标识才能识别。",
  },
  {
    kind: "address",
    label: "详细地址",
    method: "省市区 + 门牌号的组合模式匹配",
    reliable: false,
    note: "只能识别较完整的地址表述，零散的地点信息不会被替换。",
  },
  {
    kind: "url",
    label: "链接",
    method: "http/https 开头的 URL 匹配",
    reliable: true,
    note: "链接本身可能含个人标识（如个人主页），所以一并替换。",
  },
];
