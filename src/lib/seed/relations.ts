/**
 * 图谱关系种子：岗位↔技能、技能前置依赖、岗位转换链
 *
 * 岗位转换链是路径规划的骨架：先用它召回「从当前位置能到目标的
 * 可行路线」，再交给大模型做个性化排序与叙事。这样生成的路径
 * 既个性化，又不会凭空编造不存在的晋升关系。
 */

/** [岗位, 技能, 重要度 0~1, 达标分 0~100] */
export const ROLE_SKILL_SEEDS: Array<[string, string, number, number]> = [
  // 前端初级
  ["role_fe_jr", "sk_js", 1.0, 65], ["role_fe_jr", "sk_react", 0.95, 60],
  ["role_fe_jr", "sk_git", 0.7, 55], ["role_fe_jr", "sk_cross", 0.5, 45],
  ["role_fe_jr", "sk_selflearn", 0.6, 55],

  // 前端中级
  ["role_fe_mid", "sk_js", 1.0, 80], ["role_fe_mid", "sk_react", 1.0, 78],
  ["role_fe_mid", "sk_devops", 0.75, 65], ["role_fe_mid", "sk_test", 0.7, 60],
  ["role_fe_mid", "sk_scope", 0.8, 65], ["role_fe_mid", "sk_own", 0.85, 68],
  ["role_fe_mid", "sk_cross", 0.7, 62], ["role_fe_mid", "sk_prompt", 0.6, 55],

  // 全栈
  ["role_fullstack", "sk_js", 0.95, 78], ["role_fullstack", "sk_node", 0.9, 72],
  ["role_fullstack", "sk_db", 0.85, 70], ["role_fullstack", "sk_devops", 0.8, 68],
  ["role_fullstack", "sk_own", 0.95, 75], ["role_fullstack", "sk_scope", 0.85, 70],
  ["role_fullstack", "sk_test", 0.7, 62], ["role_fullstack", "sk_prompt", 0.65, 60],

  // AI 应用工程师
  ["role_ai_app", "sk_python", 0.9, 72], ["role_ai_app", "sk_rag", 1.0, 75],
  ["role_ai_app", "sk_agent", 0.95, 72], ["role_ai_app", "sk_prompt", 1.0, 80],
  ["role_ai_app", "sk_ai_eval", 0.9, 70], ["role_ai_app", "sk_ai_review", 0.85, 72],
  ["role_ai_app", "sk_ai_boundary", 0.8, 68], ["role_ai_app", "sk_node", 0.6, 60],
  ["role_ai_app", "sk_db", 0.65, 62], ["role_ai_app", "sk_own", 0.85, 72],

  // 后端中级
  ["role_be_mid", "sk_node", 0.9, 75], ["role_be_mid", "sk_db", 0.95, 76],
  ["role_be_mid", "sk_test", 0.8, 68], ["role_be_mid", "sk_devops", 0.8, 68],
  ["role_be_mid", "sk_own", 0.85, 70], ["role_be_mid", "sk_python", 0.6, 60],

  // 技术负责人
  ["role_tech_lead", "sk_judgment", 1.0, 82], ["role_tech_lead", "sk_own", 0.95, 82],
  ["role_tech_lead", "sk_cross", 0.95, 80], ["role_tech_lead", "sk_conflict", 0.9, 76],
  ["role_tech_lead", "sk_mentor", 0.85, 74], ["role_tech_lead", "sk_domain", 0.9, 76],
  ["role_tech_lead", "sk_write", 0.8, 72], ["role_tech_lead", "sk_ai_boundary", 0.75, 70],

  // 产品线
  ["role_pm_jr", "sk_write", 0.9, 60], ["role_pm_jr", "sk_cross", 0.8, 55],
  ["role_pm_jr", "sk_sql", 0.5, 45], ["role_pm_jr", "sk_selflearn", 0.6, 52],
  ["role_pm_mid", "sk_scope", 0.95, 72], ["role_pm_mid", "sk_cross", 0.95, 74],
  ["role_pm_mid", "sk_metrics", 0.85, 68], ["role_pm_mid", "sk_domain", 0.9, 72],
  ["role_pm_mid", "sk_conflict", 0.8, 66], ["role_pm_mid", "sk_write", 0.85, 70],
  ["role_ai_pm", "sk_ai_boundary", 1.0, 78], ["role_ai_pm", "sk_prompt", 0.9, 72],
  ["role_ai_pm", "sk_ai_eval", 0.9, 70], ["role_ai_pm", "sk_metrics", 0.85, 72],
  ["role_ai_pm", "sk_domain", 0.9, 74], ["role_ai_pm", "sk_cross", 0.9, 74],
  ["role_ai_pm", "sk_scope", 0.85, 72],

  // 数据线
  ["role_da_jr", "sk_sql", 1.0, 68], ["role_da_jr", "sk_viz", 0.8, 58],
  ["role_da_jr", "sk_metrics", 0.6, 50],
  ["role_da_biz", "sk_metrics", 0.95, 74], ["role_da_biz", "sk_ab", 0.85, 70],
  ["role_da_biz", "sk_domain", 0.9, 74], ["role_da_biz", "sk_sql", 0.8, 72],
  ["role_da_biz", "sk_cross", 0.85, 70], ["role_da_biz", "sk_viz", 0.75, 68],
  ["role_ds", "sk_python", 0.95, 80], ["role_ds", "sk_ab", 0.9, 78],
  ["role_ds", "sk_metrics", 0.85, 74], ["role_ds", "sk_ai_eval", 0.8, 72],

  // 设计与运营
  ["role_ux", "sk_cross", 0.85, 70], ["role_ux", "sk_metrics", 0.6, 58],
  ["role_ux", "sk_domain", 0.8, 68], ["role_ux", "sk_write", 0.7, 62],
  ["role_ops_content", "sk_write", 0.9, 62], ["role_ops_content", "sk_viz", 0.6, 52],
  ["role_ops_content", "sk_sql", 0.5, 45],
  ["role_growth", "sk_ab", 0.9, 70], ["role_growth", "sk_metrics", 0.9, 72],
  ["role_growth", "sk_domain", 0.85, 70], ["role_growth", "sk_sql", 0.75, 66],
];

/** [技能, 前置技能] */
export const SKILL_PREREQ_SEEDS: Array<[string, string]> = [
  ["sk_react", "sk_js"],
  ["sk_node", "sk_js"],
  ["sk_rag", "sk_prompt"],
  ["sk_agent", "sk_prompt"],
  ["sk_ai_eval", "sk_prompt"],
  ["sk_rag", "sk_db"],
  ["sk_ai_review", "sk_prompt"],
  ["sk_ab", "sk_sql"],
  ["sk_metrics", "sk_sql"],
  ["sk_devops", "sk_git"],
  ["sk_own", "sk_scope"],
  ["sk_conflict", "sk_cross"],
  ["sk_mentor", "sk_cross"],
  ["sk_judgment", "sk_domain"],
  ["sk_ai_boundary", "sk_ai_review"],
];

/** [起点, 终点, 类型, 难度 0~1, 典型月数, 说明] */
export const TRANSITION_SEEDS: Array<
  [string, string, "promote" | "lateral" | "pivot", number, number, string]
> = [
  ["role_fe_jr", "role_fe_mid", "promote", 0.35, 18, "常规晋升，核心是补齐交付与工程化能力"],
  ["role_fe_jr", "role_fullstack", "lateral", 0.5, 20, "向服务端延伸，需补后端与数据库"],
  ["role_fe_mid", "role_fullstack", "lateral", 0.35, 12, "前端底子已够，重点补后端与部署"],
  ["role_fe_mid", "role_ai_app", "pivot", 0.5, 14, "工程能力可复用，需补模型应用与评测"],
  ["role_fullstack", "role_ai_app", "pivot", 0.35, 10, "全栈基础与 AI 应用工程重合度高，是最短路径"],
  ["role_fullstack", "role_tech_lead", "promote", 0.6, 24, "需补跨部门推动与判断承担"],
  ["role_be_mid", "role_fullstack", "lateral", 0.4, 12, "补前端与交互实现"],
  ["role_be_mid", "role_ai_app", "pivot", 0.4, 12, "服务端能力可直接复用"],
  ["role_ai_app", "role_tech_lead", "promote", 0.55, 22, "从技术执行转向方向决策"],
  ["role_ai_app", "role_ai_pm", "pivot", 0.45, 14, "懂模型边界是 AI 产品经理的核心优势"],
  ["role_pm_jr", "role_pm_mid", "promote", 0.4, 20, "需补指标体系与跨团队推动"],
  ["role_pm_jr", "role_ai_pm", "pivot", 0.6, 24, "需系统补齐 AI 能力边界认知"],
  ["role_pm_mid", "role_ai_pm", "pivot", 0.35, 12, "产品能力已具备，重点补模型侧认知"],
  ["role_da_jr", "role_da_biz", "promote", 0.45, 18, "从取数转向洞察，是数据岗避免被替代的关键一跃"],
  ["role_da_jr", "role_ds", "promote", 0.65, 30, "需补建模与实验设计"],
  ["role_da_biz", "role_ai_pm", "pivot", 0.5, 16, "数据洞察能力可迁移到 AI 产品定义"],
  ["role_da_biz", "role_ds", "lateral", 0.5, 18, "补齐建模能力"],
  ["role_ops_content", "role_growth", "promote", 0.45, 18, "从内容执行转向策略与实验"],
  ["role_ops_content", "role_ai_pm", "pivot", 0.7, 30, "跨度较大，需补产品与技术认知"],
  ["role_growth", "role_da_biz", "lateral", 0.4, 14, "增长与业务分析共用指标与实验能力"],
  ["role_growth", "role_pm_mid", "lateral", 0.45, 16, "向产品规划延伸"],
  ["role_ux", "role_pm_mid", "lateral", 0.5, 18, "体验判断可迁移到产品决策"],
  ["role_ux", "role_ai_pm", "pivot", 0.55, 20, "需补模型能力边界认知"],
];
