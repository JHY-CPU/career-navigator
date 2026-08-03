/**
 * 第三方资源对接：统一接口
 *
 * 设计取向：所有外部平台都收敛到这两个接口后面。
 * 默认走本地样本（合规、离线可演示），配了环境变量就走真实 API。
 * 业务代码不需要知道数据来自哪里，只需要看 source 字段做标注。
 *
 * 合规约束（写进类型注释是为了让后续实现无法绕过）：
 *   - 查询只传技能关键词与城市，绝不传姓名、手机号、简历原文
 *   - 需要 third_party 授权才能调真实接口
 *   - 每次外呼都写审计日志
 */

export interface CourseQuery {
  /** 技能关键词，不含任何个人信息 */
  keywords: string[];
  maxPrice?: number;
  freeOnly?: boolean;
  lang?: string;
  limit?: number;
}

export interface CourseResult {
  id: string;
  title: string;
  provider: string;
  kind: string;
  url: string;
  hours: number;
  level: string;
  isFree: boolean;
  rating: number | null;
  /** local = 本地样本，remote = 真实第三方接口 */
  source: "local" | "remote";
  /** 明示是否为模拟数据 */
  isSimulated: boolean;
}

export interface JobQuery {
  /** 目标岗位 id（本地图谱概念，不外传） */
  roleId?: string;
  city?: string;
  /** 技能关键词 */
  skills?: string[];
  remoteOnly?: boolean;
  limit?: number;
}

export interface JobResult {
  id: string;
  title: string;
  companyType: string;
  city: string;
  salaryMin: number | null;
  salaryMax: number | null;
  expYears: number;
  education: string | null;
  skillsRequired: string[];
  description: string;
  isRemote: boolean;
  postedAt: string;
  source: "local" | "remote";
  isSimulated: boolean;
  /** 与用户技能的匹配度 0-100，本地计算 */
  matchScore?: number;
  /** 缺哪些关键技能 */
  missingSkills?: string[];
}

export interface CourseProvider {
  readonly name: string;
  isConfigured(): boolean;
  search(query: CourseQuery): Promise<CourseResult[]>;
}

export interface JobProvider {
  readonly name: string;
  isConfigured(): boolean;
  search(query: JobQuery): Promise<JobResult[]>;
}

/** 外呼时允许携带的字段白名单。实现里用它过滤，防止误传个人信息 */
export const OUTBOUND_ALLOWED_FIELDS = [
  "keywords",
  "skills",
  "city",
  "limit",
  "lang",
  "freeOnly",
  "maxPrice",
  "remoteOnly",
] as const;

export function sanitizeOutbound<T extends Record<string, unknown>>(
  payload: T
): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const key of OUTBOUND_ALLOWED_FIELDS) {
    if (key in payload && payload[key] !== undefined) {
      out[key] = payload[key];
    }
  }
  return out as Partial<T>;
}
