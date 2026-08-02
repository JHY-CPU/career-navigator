/**
 * 能力雷达图的八个维度
 *
 * 设计取向：刻意把「AI 协作力」和「不可替代性」列为独立维度，
 * 因为赛题的核心关切是「AI 时代如何保持人的不可替代性」——
 * 这两维正是传统能力模型里缺失、而当下最该被看见的部分。
 */

export const DIMENSIONS = [
  {
    key: "hard_skill",
    label: "专业硬技能",
    short: "硬技能",
    color: "#2dd4bf",
    desc: "岗位所需的核心专业能力与工具掌握程度",
  },
  {
    key: "ai_collab",
    label: "AI 协作力",
    short: "AI 协作",
    color: "#a78bfa",
    desc: "把 AI 嵌入工作流的能力，含提示设计、结果校验与边界判断",
  },
  {
    key: "data_literacy",
    label: "数据素养",
    short: "数据",
    color: "#60a5fa",
    desc: "读懂数据、用数据支撑判断与决策的能力",
  },
  {
    key: "communication",
    label: "沟通协作",
    short: "沟通",
    color: "#4ade80",
    desc: "跨角色表达、异步协作与冲突处理能力",
  },
  {
    key: "delivery",
    label: "项目交付",
    short: "交付",
    color: "#fbbf24",
    desc: "端到端把事情做完、做对、按时交付的能力",
  },
  {
    key: "learning",
    label: "学习迁移",
    short: "学习",
    color: "#38bdf8",
    desc: "获取新知并迁移到新场景的速度与质量",
  },
  {
    key: "influence",
    label: "影响力",
    short: "影响力",
    color: "#f472b6",
    desc: "对外输出、带动他人与建立专业声誉的能力",
  },
  {
    key: "irreplaceability",
    label: "不可替代性",
    short: "不可替代",
    color: "#fb923c",
    desc: "综合判断力、跨域连接与责任承担——最难被 AI 取代的部分",
  },
] as const;

export type DimensionKey = (typeof DIMENSIONS)[number]["key"];

export const DIMENSION_KEYS = DIMENSIONS.map((d) => d.key) as DimensionKey[];

export const DIMENSION_MAP = Object.fromEntries(
  DIMENSIONS.map((d) => [d.key, d])
) as Record<DimensionKey, (typeof DIMENSIONS)[number]>;

export type Radar = Record<DimensionKey, number>;

/** 空雷达图，所有维度归零 */
export function emptyRadar(): Radar {
  return Object.fromEntries(DIMENSION_KEYS.map((k) => [k, 0])) as Radar;
}

/** 把任意对象规整成合法雷达图：补齐缺失维度、裁剪越界值 */
export function normalizeRadar(input: Partial<Record<string, number>>): Radar {
  const out = emptyRadar();
  for (const k of DIMENSION_KEYS) {
    const v = input[k];
    if (typeof v === "number" && Number.isFinite(v)) {
      out[k] = Math.max(0, Math.min(100, Math.round(v)));
    }
  }
  return out;
}

export function isDimensionKey(v: string): v is DimensionKey {
  return (DIMENSION_KEYS as string[]).includes(v);
}

/** 综合分：不可替代性与 AI 协作力在当下权重更高 */
export const DIMENSION_WEIGHTS: Record<DimensionKey, number> = {
  hard_skill: 1.2,
  ai_collab: 1.15,
  data_literacy: 0.95,
  communication: 1.0,
  delivery: 1.15,
  learning: 1.0,
  influence: 0.8,
  irreplaceability: 1.25,
};

/**
 * 综合分
 *
 * 传入 only 时只在这些维度上计算。用途：新用户只自评了两三个维度，
 * 若把未评估的维度按 0 分计入，综合分会低得毫无意义。
 */
export function overallScore(radar: Radar, only?: DimensionKey[]): number {
  const keys = only && only.length > 0 ? only : DIMENSION_KEYS;
  let sum = 0;
  let weight = 0;
  for (const k of keys) {
    sum += radar[k] * DIMENSION_WEIGHTS[k];
    weight += DIMENSION_WEIGHTS[k];
  }
  return weight === 0 ? 0 : Math.round(sum / weight);
}
