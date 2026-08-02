/**
 * 技能种子数据
 *
 * 每个技能挂到雷达图的一个维度上，这样「技能达标情况」能直接
 * 汇总成「维度得分」，画像与路径规划共用同一套底层数据。
 *
 * half_life_months（技能半衰期）是本系统刻意引入的字段：
 * 它让「终身学习」从口号变成可计算的东西——半衰期短的技能
 * 需要周期性复训，系统会据此主动提醒。
 *
 * 数据来源：参考公开技术雷达与岗位 JD 构造的模拟值。
 */
import type { DimensionKey } from "@/lib/domain/dimensions";

export interface SkillSeed {
  id: string;
  name: string;
  category: "hard" | "ai" | "data" | "soft" | "domain" | "tool";
  dimension: DimensionKey;
  summary: string;
  demand_index: number;
  supply_index: number;
  half_life_months: number;
  ai_leverage: number;
}

export const SKILL_SEEDS: SkillSeed[] = [
  // ── 硬技能 ──────────────────────────────────────────────
  { id: "sk_js", name: "JavaScript/TypeScript", category: "hard", dimension: "hard_skill", summary: "现代前端与 Node 服务的基础语言能力", demand_index: 82, supply_index: 74, half_life_months: 48, ai_leverage: 0.7 },
  { id: "sk_react", name: "React 生态", category: "hard", dimension: "hard_skill", summary: "组件设计、状态管理与渲染性能", demand_index: 78, supply_index: 72, half_life_months: 30, ai_leverage: 0.72 },
  { id: "sk_node", name: "Node.js 服务端", category: "hard", dimension: "hard_skill", summary: "接口开发、鉴权与服务组织", demand_index: 70, supply_index: 58, half_life_months: 42, ai_leverage: 0.66 },
  { id: "sk_db", name: "数据库与建模", category: "hard", dimension: "hard_skill", summary: "表结构设计、索引与查询优化", demand_index: 74, supply_index: 60, half_life_months: 72, ai_leverage: 0.5 },
  { id: "sk_python", name: "Python 工程", category: "hard", dimension: "hard_skill", summary: "脚本、数据处理与模型调用", demand_index: 80, supply_index: 70, half_life_months: 60, ai_leverage: 0.68 },
  { id: "sk_devops", name: "工程化与部署", category: "tool", dimension: "delivery", summary: "构建、CI/CD 与线上发布", demand_index: 72, supply_index: 48, half_life_months: 36, ai_leverage: 0.55 },
  { id: "sk_test", name: "测试与质量保障", category: "hard", dimension: "delivery", summary: "单元测试、集成测试与回归策略", demand_index: 66, supply_index: 42, half_life_months: 60, ai_leverage: 0.6 },
  { id: "sk_git", name: "版本协作", category: "tool", dimension: "delivery", summary: "分支策略、代码评审与协作规范", demand_index: 70, supply_index: 66, half_life_months: 84, ai_leverage: 0.4 },

  // ── AI 协作类：本系统的重点维度 ──────────────────────────
  { id: "sk_prompt", name: "提示词工程", category: "ai", dimension: "ai_collab", summary: "把模糊需求转成模型可稳定执行的指令", demand_index: 84, supply_index: 52, half_life_months: 18, ai_leverage: 0.95 },
  { id: "sk_rag", name: "RAG 与向量检索", category: "ai", dimension: "ai_collab", summary: "让模型基于私有知识作答，含召回与重排", demand_index: 86, supply_index: 40, half_life_months: 20, ai_leverage: 0.92 },
  { id: "sk_agent", name: "Agent 与工具编排", category: "ai", dimension: "ai_collab", summary: "多步任务拆解、工具调用与流程编排", demand_index: 85, supply_index: 36, half_life_months: 18, ai_leverage: 0.94 },
  { id: "sk_ai_eval", name: "AI 效果评测", category: "ai", dimension: "ai_collab", summary: "构造评测集、量化模型效果与回归", demand_index: 78, supply_index: 30, half_life_months: 24, ai_leverage: 0.85 },
  { id: "sk_ai_review", name: "AI 产出审校", category: "ai", dimension: "irreplaceability", summary: "识别 AI 输出中的错误、幻觉与风险——最关键的人类把关能力", demand_index: 80, supply_index: 34, half_life_months: 36, ai_leverage: 0.3 },
  { id: "sk_ai_boundary", name: "人机分工判断", category: "ai", dimension: "irreplaceability", summary: "判断哪些环节该交给 AI、哪些必须由人负责", demand_index: 76, supply_index: 28, half_life_months: 42, ai_leverage: 0.25 },

  // ── 数据素养 ────────────────────────────────────────────
  { id: "sk_sql", name: "SQL 与取数", category: "data", dimension: "data_literacy", summary: "多表关联查询与数据校验", demand_index: 76, supply_index: 74, half_life_months: 96, ai_leverage: 0.88 },
  { id: "sk_metrics", name: "指标体系设计", category: "data", dimension: "data_literacy", summary: "定义能驱动决策的指标而非好看的数字", demand_index: 74, supply_index: 42, half_life_months: 72, ai_leverage: 0.45 },
  { id: "sk_ab", name: "实验设计与归因", category: "data", dimension: "data_literacy", summary: "A/B 实验、样本量估算与结果解读", demand_index: 70, supply_index: 38, half_life_months: 84, ai_leverage: 0.5 },
  { id: "sk_viz", name: "数据可视化表达", category: "data", dimension: "data_literacy", summary: "把数据讲成能被决策者听懂的故事", demand_index: 66, supply_index: 56, half_life_months: 60, ai_leverage: 0.7 },

  // ── 软技能 ──────────────────────────────────────────────
  { id: "sk_async", name: "异步沟通", category: "soft", dimension: "communication", summary: "远程与跨时区场景下消除歧义的表达能力", demand_index: 72, supply_index: 44, half_life_months: 120, ai_leverage: 0.35 },
  { id: "sk_cross", name: "跨岗位沟通", category: "soft", dimension: "communication", summary: "与产品、设计、业务方对齐目标与约束", demand_index: 78, supply_index: 50, half_life_months: 120, ai_leverage: 0.3 },
  { id: "sk_conflict", name: "冲突与协商", category: "soft", dimension: "communication", summary: "在资源与优先级冲突中达成可执行结论", demand_index: 68, supply_index: 36, half_life_months: 120, ai_leverage: 0.2 },
  { id: "sk_write", name: "结构化写作", category: "soft", dimension: "influence", summary: "把复杂问题写清楚，沉淀为可复用资产", demand_index: 70, supply_index: 46, half_life_months: 120, ai_leverage: 0.75 },
  { id: "sk_share", name: "公开表达与分享", category: "soft", dimension: "influence", summary: "对外输出，建立专业声誉", demand_index: 58, supply_index: 30, half_life_months: 120, ai_leverage: 0.4 },
  { id: "sk_mentor", name: "带人与反馈", category: "soft", dimension: "influence", summary: "帮助他人成长并给出可执行反馈", demand_index: 60, supply_index: 32, half_life_months: 120, ai_leverage: 0.2 },

  // ── 交付与学习 ──────────────────────────────────────────
  { id: "sk_scope", name: "需求拆解", category: "soft", dimension: "delivery", summary: "把模糊目标拆成可排期、可验收的任务", demand_index: 80, supply_index: 44, half_life_months: 120, ai_leverage: 0.6 },
  { id: "sk_own", name: "端到端负责", category: "soft", dimension: "delivery", summary: "从需求到上线全程兜住结果", demand_index: 82, supply_index: 38, half_life_months: 120, ai_leverage: 0.25 },
  { id: "sk_selflearn", name: "自主学习方法", category: "soft", dimension: "learning", summary: "自己找路径、找资源、验证掌握程度", demand_index: 76, supply_index: 52, half_life_months: 120, ai_leverage: 0.65 },
  { id: "sk_transfer", name: "知识迁移", category: "soft", dimension: "learning", summary: "把已有经验套用到陌生领域", demand_index: 74, supply_index: 40, half_life_months: 120, ai_leverage: 0.4 },
  { id: "sk_domain", name: "业务领域理解", category: "domain", dimension: "irreplaceability", summary: "懂业务怎么赚钱、用户到底要什么", demand_index: 84, supply_index: 34, half_life_months: 96, ai_leverage: 0.3 },
  { id: "sk_judgment", name: "复杂判断与取舍", category: "soft", dimension: "irreplaceability", summary: "信息不全时做决策并承担后果", demand_index: 80, supply_index: 26, half_life_months: 120, ai_leverage: 0.15 },
];
