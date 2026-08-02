/**
 * 画像录入的校验与完整度计算
 *
 * 完整度不是简单数「填了几个字段」，而是按「这一项对建议质量的影响」加权。
 * 界面会告诉用户「补哪一项最能提升建议准确度」，让填表变成有回报的事。
 */
import { z } from "zod";

export const StageSchema = z.enum([
  "student",
  "fresh_grad",
  "junior",
  "mid",
  "senior",
  "transition",
]);

export const STAGE_LABELS: Record<z.infer<typeof StageSchema>, string> = {
  student: "在校生",
  fresh_grad: "应届毕业生",
  junior: "职场新人（1-3 年）",
  mid: "中级（3-8 年）",
  senior: "资深（8 年以上）",
  transition: "转型期",
};

export const AGE_BANDS = ["18-22", "23-27", "28-33", "34-40", "41-50", "50+"] as const;

export const EducationSchema = z.object({
  degree: z.string().max(20).optional(),
  school_tier: z.string().max(20).optional(),
  major: z.string().max(50).optional(),
  grad_year: z.number().int().min(1970).max(2040).optional(),
});

export const ExperienceItemSchema = z.object({
  org_type: z.string().max(30),
  role: z.string().max(40),
  months: z.number().int().min(0).max(600),
  highlights: z.array(z.string().max(200)).max(6).default([]),
});

export const ConstraintsSchema = z.object({
  weekly_hours: z.number().min(0).max(80).optional(),
  budget_yuan: z.number().min(0).max(1_000_000).optional(),
  relocate: z.boolean().optional(),
  note: z.string().max(300).optional(),
});

export const InterestsSchema = z.object({
  r: z.number().min(0).max(100),
  i: z.number().min(0).max(100),
  a: z.number().min(0).max(100),
  s: z.number().min(0).max(100),
  e: z.number().min(0).max(100),
  c: z.number().min(0).max(100),
});

/** 分步提交：每一步只校验自己那部分，允许中途保存退出 */
export const ProfilePatchSchema = z.object({
  stage: StageSchema.optional(),
  age_band: z.enum(AGE_BANDS).optional(),
  city: z.string().max(30).optional(),
  education: EducationSchema.optional(),
  experience: z.array(ExperienceItemSchema).max(10).optional(),
  interests: InterestsSchema.optional(),
  constraints: ConstraintsSchema.optional(),
  target_role_id: z.string().max(40).optional(),
  target_note: z.string().max(500).optional(),
  raw_resume: z.string().max(20_000).optional(),
  /** 技能自评 [skill_id, 0-100] */
  skills: z.array(z.tuple([z.string().max(40), z.number().min(0).max(100)])).max(60).optional(),
});

export type ProfilePatch = z.infer<typeof ProfilePatchSchema>;

// ── 完整度 ──────────────────────────────────────────────────
export interface CompletenessItem {
  key: string;
  label: string;
  weight: number;
  filled: boolean;
  /** 补齐这项能带来什么，写给用户看 */
  payoff: string;
}

export interface ProfileFields {
  stage: string | null;
  city: string | null;
  education: unknown;
  experience: unknown;
  interests: unknown;
  constraints: unknown;
  target_role_id: string | null;
  skillCount: number;
}

function notEmpty(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v as object).length > 0;
  return true;
}

export function completenessBreakdown(f: ProfileFields): CompletenessItem[] {
  return [
    {
      key: "stage",
      label: "职业阶段",
      weight: 0.12,
      filled: notEmpty(f.stage),
      payoff: "决定路径的起点和节奏，不填会按最保守的假设规划",
    },
    {
      key: "target_role",
      label: "目标岗位",
      weight: 0.24,
      filled: notEmpty(f.target_role_id),
      payoff: "没有目标就没有基准线，雷达图的差距对比和匹配度都无法计算",
    },
    {
      key: "skills",
      label: "技能自评",
      weight: 0.22,
      filled: f.skillCount >= 5,
      payoff: "技能分是差距计算的直接输入，至少评 5 项才有意义",
    },
    {
      key: "experience",
      label: "经历",
      weight: 0.16,
      filled: notEmpty(f.experience),
      payoff: "决定哪些能力可以迁移复用，影响转岗路线的可行性判断",
    },
    {
      key: "constraints",
      label: "可投入时间",
      weight: 0.14,
      filled: notEmpty(f.constraints),
      payoff: "不知道你每周有多少小时，排出来的计划大概率完不成",
    },
    {
      key: "interests",
      label: "兴趣测评",
      weight: 0.07,
      filled: notEmpty(f.interests),
      payoff: "在多条可行路线之间做选择时的加权依据",
    },
    {
      key: "education",
      label: "教育背景",
      weight: 0.05,
      filled: notEmpty(f.education),
      payoff: "仅用于识别可迁移的专业基础，不参与匹配度打分",
    },
  ];
}

export function computeCompleteness(f: ProfileFields): number {
  const items = completenessBreakdown(f);
  const got = items.reduce((s, i) => s + (i.filled ? i.weight : 0), 0);
  const total = items.reduce((s, i) => s + i.weight, 0);
  return Math.round((got / total) * 100) / 100;
}

/** 下一步最该补什么：未填项里权重最高的 */
export function nextBestAction(f: ProfileFields): CompletenessItem | null {
  const unfilled = completenessBreakdown(f)
    .filter((i) => !i.filled)
    .sort((a, b) => b.weight - a.weight);
  return unfilled[0] ?? null;
}
