/**
 * 学习资源种子数据
 *
 * 数据来源声明：以下条目参考公开教育平台的课程分类与主题构造。
 * 标注 is_simulated=1 的为模拟条目，url 可能不指向真实页面，
 * 界面上会明示。真实对接第三方 API 在阶段 4 完成。
 *
 * 选取原则：优先免费、优先中文、优先带动手项目的资源——
 * 这三点直接决定用户会不会真的学下去。
 */

export interface CourseSeed {
  id: string;
  title: string;
  provider: string;
  kind: "course" | "book" | "project" | "doc" | "certification";
  url: string;
  hours: number;
  level: "intro" | "inter" | "advanced";
  is_free: boolean;
  rating: number;
  lang: string;
  /** 关联技能与匹配度 */
  skills: Array<[string, number]>;
}

export const COURSE_SEEDS: CourseSeed[] = [
  // ── 前端与语言基础 ──────────────────────────────────────
  {
    id: "c_mdn_js", title: "MDN JavaScript 指南", provider: "MDN", kind: "doc",
    url: "https://developer.mozilla.org/zh-CN/docs/Web/JavaScript",
    hours: 30, level: "intro", is_free: true, rating: 4.8, lang: "zh",
    skills: [["sk_js", 0.95]],
  },
  {
    id: "c_ts_handbook", title: "TypeScript 官方手册", provider: "TypeScript", kind: "doc",
    url: "https://www.typescriptlang.org/zh/docs/handbook/intro.html",
    hours: 20, level: "inter", is_free: true, rating: 4.7, lang: "zh",
    skills: [["sk_js", 0.85]],
  },
  {
    id: "c_react_docs", title: "React 官方教程（新版文档）", provider: "React", kind: "doc",
    url: "https://zh-hans.react.dev/learn",
    hours: 25, level: "intro", is_free: true, rating: 4.8, lang: "zh",
    skills: [["sk_react", 0.95], ["sk_js", 0.5]],
  },
  {
    id: "c_react_proj", title: "实战项目：从零做一个可上线的待办应用", provider: "自建", kind: "project",
    url: "", hours: 16, level: "intro", is_free: true, rating: 4.5, lang: "zh",
    skills: [["sk_react", 0.8], ["sk_devops", 0.6], ["sk_own", 0.7]],
  },

  // ── 后端与数据库 ────────────────────────────────────────
  {
    id: "c_node_guide", title: "Node.js 官方入门指南", provider: "Node.js", kind: "doc",
    url: "https://nodejs.org/zh-cn/learn",
    hours: 22, level: "intro", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_node", 0.9]],
  },
  {
    id: "c_sql_khan", title: "SQL 与关系型数据库入门", provider: "可汗学院", kind: "course",
    url: "https://zh.khanacademy.org/computing/computer-programming/sql",
    hours: 14, level: "intro", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_sql", 0.9], ["sk_db", 0.6]],
  },
  {
    id: "c_db_design", title: "数据库设计与索引优化", provider: "自建", kind: "course",
    url: "", hours: 18, level: "inter", is_free: true, rating: 4.4, lang: "zh",
    skills: [["sk_db", 0.9]],
  },

  // ── Python 与数据 ───────────────────────────────────────
  {
    id: "c_py_official", title: "Python 官方教程", provider: "Python", kind: "doc",
    url: "https://docs.python.org/zh-cn/3/tutorial/",
    hours: 24, level: "intro", is_free: true, rating: 4.7, lang: "zh",
    skills: [["sk_python", 0.9]],
  },
  {
    id: "c_stats_khan", title: "统计学与概率", provider: "可汗学院", kind: "course",
    url: "https://zh.khanacademy.org/math/statistics-probability",
    hours: 40, level: "intro", is_free: true, rating: 4.7, lang: "zh",
    skills: [["sk_ab", 0.85], ["sk_metrics", 0.5]],
  },
  {
    id: "c_ab_test", title: "A/B 实验设计与结果解读", provider: "自建", kind: "course",
    url: "", hours: 12, level: "inter", is_free: true, rating: 4.5, lang: "zh",
    skills: [["sk_ab", 0.9], ["sk_metrics", 0.6]],
  },
  {
    id: "c_metrics", title: "指标体系设计：从业务目标到北极星指标", provider: "自建", kind: "course",
    url: "", hours: 10, level: "inter", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_metrics", 0.95], ["sk_domain", 0.4]],
  },
  {
    id: "c_viz", title: "数据可视化与叙事表达", provider: "自建", kind: "course",
    url: "", hours: 8, level: "intro", is_free: true, rating: 4.3, lang: "zh",
    skills: [["sk_viz", 0.9]],
  },

  // ── AI 协作类：本系统最重视的一组 ────────────────────────
  {
    id: "c_prompt_guide", title: "提示词工程指南", provider: "开源社区", kind: "doc",
    url: "https://www.promptingguide.ai/zh",
    hours: 12, level: "intro", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_prompt", 0.95]],
  },
  {
    id: "c_prompt_proj", title: "实战：为自己的工作流写 5 个可复用提示词模板", provider: "自建", kind: "project",
    url: "", hours: 6, level: "intro", is_free: true, rating: 4.5, lang: "zh",
    skills: [["sk_prompt", 0.9], ["sk_ai_boundary", 0.5]],
  },
  {
    id: "c_rag_course", title: "RAG 系统构建：从文档切分到召回重排", provider: "自建", kind: "course",
    url: "", hours: 26, level: "inter", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_rag", 0.95], ["sk_db", 0.4], ["sk_python", 0.4]],
  },
  {
    id: "c_rag_proj", title: "实战：给自己的笔记做一个能问答的 RAG 应用", provider: "自建", kind: "project",
    url: "", hours: 20, level: "inter", is_free: true, rating: 4.7, lang: "zh",
    skills: [["sk_rag", 0.9], ["sk_own", 0.7], ["sk_ai_eval", 0.5]],
  },
  {
    id: "c_agent_course", title: "Agent 与工具编排：让模型自己调工具", provider: "自建", kind: "course",
    url: "", hours: 22, level: "advanced", is_free: true, rating: 4.5, lang: "zh",
    skills: [["sk_agent", 0.95], ["sk_prompt", 0.5]],
  },
  {
    id: "c_mcp_doc", title: "MCP 协议规范与实现", provider: "Model Context Protocol", kind: "doc",
    url: "https://modelcontextprotocol.io/docs",
    hours: 10, level: "inter", is_free: true, rating: 4.5, lang: "en",
    skills: [["sk_agent", 0.8]],
  },
  {
    id: "c_ai_eval", title: "AI 效果评测：构造评测集与量化回归", provider: "自建", kind: "course",
    url: "", hours: 16, level: "inter", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_ai_eval", 0.95], ["sk_metrics", 0.5]],
  },
  {
    id: "c_ai_review", title: "AI 产出审校训练：识别幻觉与隐蔽错误", provider: "自建", kind: "project",
    url: "", hours: 8, level: "inter", is_free: true, rating: 4.8, lang: "zh",
    skills: [["sk_ai_review", 0.95], ["sk_ai_boundary", 0.7], ["sk_judgment", 0.4]],
  },
  {
    id: "c_ai_boundary", title: "人机分工设计：哪些环节必须由人负责", provider: "自建", kind: "course",
    url: "", hours: 10, level: "advanced", is_free: true, rating: 4.7, lang: "zh",
    skills: [["sk_ai_boundary", 0.95], ["sk_judgment", 0.6]],
  },

  // ── 工程化与交付 ────────────────────────────────────────
  {
    id: "c_git_book", title: "Pro Git（中文版）", provider: "Git", kind: "book",
    url: "https://git-scm.com/book/zh/v2",
    hours: 15, level: "intro", is_free: true, rating: 4.8, lang: "zh",
    skills: [["sk_git", 0.95]],
  },
  {
    id: "c_cicd", title: "CI/CD 实战：从 push 到自动上线", provider: "自建", kind: "course",
    url: "", hours: 14, level: "inter", is_free: true, rating: 4.5, lang: "zh",
    skills: [["sk_devops", 0.95], ["sk_git", 0.5], ["sk_test", 0.4]],
  },
  {
    id: "c_testing", title: "测试策略：单元、集成与回归的边界", provider: "自建", kind: "course",
    url: "", hours: 16, level: "inter", is_free: true, rating: 4.4, lang: "zh",
    skills: [["sk_test", 0.95]],
  },
  {
    id: "c_deploy_proj", title: "实战：把一个项目完整部署到公网并配好域名", provider: "自建", kind: "project",
    url: "", hours: 8, level: "intro", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_devops", 0.85], ["sk_own", 0.6]],
  },
  {
    id: "c_scope", title: "需求拆解：把模糊目标变成可验收的任务", provider: "自建", kind: "course",
    url: "", hours: 8, level: "intro", is_free: true, rating: 4.5, lang: "zh",
    skills: [["sk_scope", 0.95], ["sk_own", 0.5]],
  },

  // ── 沟通与影响力 ────────────────────────────────────────
  {
    id: "c_async", title: "异步沟通：远程与跨时区协作的表达规范", provider: "自建", kind: "course",
    url: "", hours: 6, level: "intro", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_async", 0.95], ["sk_cross", 0.4]],
  },
  {
    id: "c_cross_role", title: "跨岗位沟通：与产品、业务方对齐目标", provider: "自建", kind: "course",
    url: "", hours: 8, level: "inter", is_free: true, rating: 4.5, lang: "zh",
    skills: [["sk_cross", 0.95], ["sk_conflict", 0.5]],
  },
  {
    id: "c_conflict", title: "冲突与协商：在优先级冲突中拿到结论", provider: "自建", kind: "course",
    url: "", hours: 8, level: "advanced", is_free: true, rating: 4.4, lang: "zh",
    skills: [["sk_conflict", 0.95]],
  },
  {
    id: "c_write", title: "结构化写作：把复杂问题写清楚", provider: "自建", kind: "course",
    url: "", hours: 10, level: "intro", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_write", 0.95]],
  },
  {
    id: "c_share_proj", title: "实战：把一次踩坑经历写成一篇技术复盘并公开发布", provider: "自建", kind: "project",
    url: "", hours: 6, level: "intro", is_free: true, rating: 4.5, lang: "zh",
    skills: [["sk_share", 0.9], ["sk_write", 0.7]],
  },
  {
    id: "c_mentor", title: "带人与给反馈：让建议真的能被听进去", provider: "自建", kind: "course",
    url: "", hours: 8, level: "inter", is_free: true, rating: 4.4, lang: "zh",
    skills: [["sk_mentor", 0.95]],
  },

  // ── 学习方法与判断 ──────────────────────────────────────
  {
    id: "c_learn_how", title: "Learning How to Learn（学习之道）", provider: "Coursera", kind: "course",
    url: "https://www.coursera.org/learn/learning-how-to-learn",
    hours: 15, level: "intro", is_free: true, rating: 4.8, lang: "en",
    skills: [["sk_selflearn", 0.9], ["sk_transfer", 0.6]],
  },
  {
    id: "c_transfer", title: "知识迁移：把已有经验用到陌生领域", provider: "自建", kind: "course",
    url: "", hours: 6, level: "inter", is_free: true, rating: 4.3, lang: "zh",
    skills: [["sk_transfer", 0.9]],
  },
  {
    id: "c_domain", title: "业务领域理解：搞清这门生意怎么赚钱", provider: "自建", kind: "course",
    url: "", hours: 12, level: "inter", is_free: true, rating: 4.6, lang: "zh",
    skills: [["sk_domain", 0.95]],
  },
  {
    id: "c_judgment", title: "信息不全时的决策与取舍", provider: "自建", kind: "course",
    url: "", hours: 10, level: "advanced", is_free: true, rating: 4.7, lang: "zh",
    skills: [["sk_judgment", 0.95], ["sk_domain", 0.4]],
  },
];
