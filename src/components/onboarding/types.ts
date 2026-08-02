/** onboarding 向导的共享类型与草稿状态 */

export interface RoleOption {
  id: string;
  name: string;
  family: string;
  level: number;
  demand_trend: number;
  ai_risk: number;
}

export interface SkillOption {
  id: string;
  name: string;
  category: string;
  dimension: string;
  summary: string;
}

export interface ExperienceDraft {
  org_type: string;
  role: string;
  months: number | "";
  highlights: string;
}

export interface Draft {
  stage: string | null;
  ageBand: string | null;
  city: string;
  degree: string;
  schoolTier: string;
  major: string;
  gradYear: number | "";
  experience: ExperienceDraft[];
  riasec: Record<string, number>;
  skills: Record<string, number>;
  targetRoleId: string | null;
  targetNote: string;
  weeklyHours: number | "";
  budget: number | "";
  relocate: boolean;
  constraintNote: string;
  rawResume: string;
}

export function emptyDraft(): Draft {
  return {
    stage: null,
    ageBand: null,
    city: "",
    degree: "",
    schoolTier: "",
    major: "",
    gradYear: "",
    experience: [],
    riasec: {},
    skills: {},
    targetRoleId: null,
    targetNote: "",
    weeklyHours: "",
    budget: "",
    relocate: false,
    constraintNote: "",
    rawResume: "",
  };
}

export const STEPS = [
  { key: "basic", title: "基础信息", hint: "你现在处在哪个阶段" },
  { key: "education", title: "教育背景", hint: "识别可迁移的专业基础" },
  { key: "experience", title: "经历", hint: "哪些能力可以复用" },
  { key: "interests", title: "兴趣测评", hint: "12 题霍兰德简版" },
  { key: "skills", title: "技能自评", hint: "差距计算的直接输入" },
  { key: "target", title: "目标与约束", hint: "决定路径终点与节奏" },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];

/** 把草稿转成提交给后端的 patch */
export function draftToPatch(draft: Draft, step: StepKey): Record<string, unknown> {
  switch (step) {
    case "basic":
      return {
        stage: draft.stage ?? undefined,
        age_band: draft.ageBand ?? undefined,
        city: draft.city || undefined,
      };
    case "education":
      return {
        education: {
          degree: draft.degree || undefined,
          school_tier: draft.schoolTier || undefined,
          major: draft.major || undefined,
          grad_year: draft.gradYear === "" ? undefined : draft.gradYear,
        },
      };
    case "experience":
      return {
        experience: draft.experience
          .filter((e) => e.role.trim() && e.org_type.trim())
          .map((e) => ({
            org_type: e.org_type.trim(),
            role: e.role.trim(),
            months: e.months === "" ? 0 : e.months,
            highlights: e.highlights
              .split("\n")
              .map((h) => h.trim())
              .filter(Boolean)
              .slice(0, 6),
          })),
      };
    case "interests":
      return {}; // 兴趣分由后端按作答换算，单独走 riasec 提交
    case "skills":
      return {
        skills: Object.entries(draft.skills).map(
          ([id, score]) => [id, score] as [string, number]
        ),
      };
    case "target":
      return {
        target_role_id: draft.targetRoleId ?? undefined,
        target_note: draft.targetNote || undefined,
        constraints: {
          weekly_hours: draft.weeklyHours === "" ? undefined : draft.weeklyHours,
          budget_yuan: draft.budget === "" ? undefined : draft.budget,
          relocate: draft.relocate,
          note: draft.constraintNote || undefined,
        },
      };
  }
}
