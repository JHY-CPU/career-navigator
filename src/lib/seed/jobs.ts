/**
 * 职业认证与招聘岗位样本
 *
 * 数据来源声明：全部为参赛团队参考公开招聘信息的字段结构与常见
 * 表述自行构造的模拟数据。公司名一律只存类型（如「互联网中厂」），
 * 不含任何真实企业或个人信息。薪资区间为构造值，不代表市场行情。
 */

export interface CertSeed {
  id: string;
  name: string;
  issuer: string;
  role_family: string;
  value_index: number;
  cost_yuan: number;
  prep_hours: number;
}

export const CERT_SEEDS: CertSeed[] = [
  { id: "cert_pmp", name: "PMP 项目管理专业人士", issuer: "PMI", role_family: "产品", value_index: 68, cost_yuan: 4500, prep_hours: 120 },
  { id: "cert_aws_sa", name: "云架构师助理级认证", issuer: "主流云厂商", role_family: "技术", value_index: 72, cost_yuan: 1100, prep_hours: 90 },
  { id: "cert_data_analyst", name: "数据分析师职业认证", issuer: "行业协会", role_family: "数据", value_index: 55, cost_yuan: 2000, prep_hours: 80 },
  { id: "cert_ai_eng", name: "AI 工程应用能力认证", issuer: "行业协会", role_family: "技术", value_index: 61, cost_yuan: 2600, prep_hours: 100 },
  { id: "cert_ux", name: "用户体验设计专业认证", issuer: "设计协会", role_family: "设计", value_index: 52, cost_yuan: 3200, prep_hours: 70 },
  { id: "cert_scrum", name: "敏捷教练认证", issuer: "敏捷联盟", role_family: "产品", value_index: 58, cost_yuan: 5800, prep_hours: 40 },
];

export interface JobSeed {
  id: string;
  role_id: string;
  title: string;
  company_type: string;
  city: string;
  salary_min: number;
  salary_max: number;
  exp_years: number;
  education: string;
  skills_req: string[];
  description: string;
  is_remote: boolean;
  /** 距今天数，用于生成 posted_at */
  days_ago: number;
}

export const JOB_SEEDS: JobSeed[] = [
  // ── AI 应用工程师 ───────────────────────────────────────
  {
    id: "job_ai_1", role_id: "role_ai_app", title: "AI 应用开发工程师",
    company_type: "互联网中厂", city: "杭州", salary_min: 25000, salary_max: 40000,
    exp_years: 2, education: "本科",
    skills_req: ["sk_prompt", "sk_rag", "sk_python", "sk_ai_eval"],
    description: "负责将大模型能力落地为产品功能，搭建 RAG 检索链路并建立效果评测体系。要求能独立完成从需求到上线的闭环。",
    is_remote: false, days_ago: 2,
  },
  {
    id: "job_ai_2", role_id: "role_ai_app", title: "大模型应用工程师（Agent 方向）",
    company_type: "AI 创业公司", city: "北京", salary_min: 30000, salary_max: 50000,
    exp_years: 3, education: "本科",
    skills_req: ["sk_agent", "sk_prompt", "sk_python", "sk_ai_review"],
    description: "设计并实现多步任务的 Agent 编排，负责工具调用链路的稳定性与结果校验机制。",
    is_remote: true, days_ago: 5,
  },
  {
    id: "job_ai_3", role_id: "role_ai_app", title: "AI 应用工程师",
    company_type: "传统行业数字化部门", city: "成都", salary_min: 20000, salary_max: 32000,
    exp_years: 2, education: "不限",
    skills_req: ["sk_rag", "sk_prompt", "sk_node", "sk_db"],
    description: "把企业内部知识库接入大模型问答，需要有实际落地经验，能处理私有数据的检索与权限问题。",
    is_remote: false, days_ago: 9,
  },
  {
    id: "job_ai_4", role_id: "role_ai_app", title: "AI 工程师（应届可投）",
    company_type: "互联网大厂", city: "深圳", salary_min: 22000, salary_max: 30000,
    exp_years: 0, education: "本科",
    skills_req: ["sk_python", "sk_prompt", "sk_ai_eval"],
    description: "面向应届生的 AI 应用岗，要求有完整的模型应用项目经历，实习或个人项目均可。",
    is_remote: false, days_ago: 1,
  },

  // ── 全栈与前端 ──────────────────────────────────────────
  {
    id: "job_fs_1", role_id: "role_fullstack", title: "全栈工程师",
    company_type: "互联网中厂", city: "杭州", salary_min: 20000, salary_max: 32000,
    exp_years: 3, education: "本科",
    skills_req: ["sk_js", "sk_node", "sk_db", "sk_devops"],
    description: "独立负责业务模块的前后端开发与部署，要求有端到端交付经验。",
    is_remote: false, days_ago: 4,
  },
  {
    id: "job_fs_2", role_id: "role_fullstack", title: "全栈开发（远程）",
    company_type: "海外远程团队", city: "不限", salary_min: 25000, salary_max: 42000,
    exp_years: 3, education: "不限",
    skills_req: ["sk_js", "sk_node", "sk_async", "sk_own"],
    description: "全远程协作，跨时区团队。除技术能力外，特别看重异步沟通与自驱交付能力。",
    is_remote: true, days_ago: 7,
  },
  {
    id: "job_fe_1", role_id: "role_fe_mid", title: "前端开发工程师",
    company_type: "互联网中厂", city: "杭州", salary_min: 18000, salary_max: 26000,
    exp_years: 2, education: "本科",
    skills_req: ["sk_js", "sk_react", "sk_devops"],
    description: "负责前端模块开发与性能优化，参与工程化建设。",
    is_remote: false, days_ago: 3,
  },
  {
    id: "job_fe_2", role_id: "role_fe_jr", title: "前端开发（初级）",
    company_type: "创业公司", city: "武汉", salary_min: 9000, salary_max: 14000,
    exp_years: 1, education: "不限",
    skills_req: ["sk_js", "sk_react"],
    description: "页面与交互实现，跟随需求排期完成组件开发。",
    is_remote: false, days_ago: 12,
  },

  // ── 产品线 ──────────────────────────────────────────────
  {
    id: "job_aipm_1", role_id: "role_ai_pm", title: "AI 产品经理",
    company_type: "互联网大厂", city: "杭州", salary_min: 28000, salary_max: 45000,
    exp_years: 3, education: "本科",
    skills_req: ["sk_ai_boundary", "sk_prompt", "sk_metrics", "sk_domain"],
    description: "定义 AI 驱动的产品形态，设计人机分工方案并建立效果度量指标。需要理解模型能力边界。",
    is_remote: false, days_ago: 2,
  },
  {
    id: "job_aipm_2", role_id: "role_ai_pm", title: "AI 产品经理（内容方向）",
    company_type: "内容平台", city: "成都", salary_min: 22000, salary_max: 35000,
    exp_years: 3, education: "不限",
    skills_req: ["sk_ai_boundary", "sk_prompt", "sk_domain", "sk_cross"],
    description: "负责内容生产链路的 AI 化改造。有内容运营背景转型者优先——需要真正懂内容生产的痛点在哪。",
    is_remote: false, days_ago: 6,
  },
  {
    id: "job_pm_1", role_id: "role_pm_mid", title: "产品经理",
    company_type: "SaaS 公司", city: "上海", salary_min: 18000, salary_max: 28000,
    exp_years: 3, education: "本科",
    skills_req: ["sk_scope", "sk_cross", "sk_metrics", "sk_write"],
    description: "负责产品线规划与需求优先级排布，推动跨团队协作落地。",
    is_remote: false, days_ago: 8,
  },

  // ── 数据线 ──────────────────────────────────────────────
  {
    id: "job_ba_1", role_id: "role_da_biz", title: "业务分析师",
    company_type: "零售集团", city: "武汉", salary_min: 15000, salary_max: 24000,
    exp_years: 2, education: "本科",
    skills_req: ["sk_metrics", "sk_sql", "sk_ab", "sk_domain"],
    description: "从数据中提炼业务洞察并推动决策落地。不只做报表，要能给出可执行的建议。",
    is_remote: false, days_ago: 3,
  },
  {
    id: "job_ba_2", role_id: "role_da_biz", title: "业务分析师（应届可投）",
    company_type: "互联网中厂", city: "杭州", salary_min: 13000, salary_max: 19000,
    exp_years: 0, education: "本科",
    skills_req: ["sk_sql", "sk_metrics", "sk_viz"],
    description: "面向应届生，要求有数据分析相关的课程项目或竞赛经历。",
    is_remote: false, days_ago: 1,
  },
  {
    id: "job_da_1", role_id: "role_da_jr", title: "数据分析专员",
    company_type: "电商公司", city: "广州", salary_min: 9000, salary_max: 13000,
    exp_years: 1, education: "不限",
    skills_req: ["sk_sql", "sk_viz"],
    description: "日常取数与报表维护，支撑业务方的数据查询需求。",
    is_remote: false, days_ago: 15,
  },

  // ── 运营与设计 ──────────────────────────────────────────
  {
    id: "job_growth_1", role_id: "role_growth", title: "增长运营",
    company_type: "消费品公司", city: "成都", salary_min: 14000, salary_max: 22000,
    exp_years: 3, education: "不限",
    skills_req: ["sk_ab", "sk_metrics", "sk_domain", "sk_sql"],
    description: "负责用户增长策略设计与渠道实验，用数据驱动投放优化。",
    is_remote: false, days_ago: 5,
  },
  {
    id: "job_ops_1", role_id: "role_ops_content", title: "内容运营",
    company_type: "MCN 机构", city: "成都", salary_min: 7000, salary_max: 11000,
    exp_years: 2, education: "不限",
    skills_req: ["sk_write", "sk_viz"],
    description: "内容选题、生产与渠道分发，负责数据复盘。",
    is_remote: false, days_ago: 18,
  },
  {
    id: "job_ux_1", role_id: "role_ux", title: "体验设计师",
    company_type: "互联网中厂", city: "北京", salary_min: 15000, salary_max: 24000,
    exp_years: 3, education: "本科",
    skills_req: ["sk_cross", "sk_domain", "sk_metrics"],
    description: "负责用户研究与交互方案设计，建立体验度量体系。",
    is_remote: false, days_ago: 10,
  },
  {
    id: "job_lead_1", role_id: "role_tech_lead", title: "技术负责人",
    company_type: "互联网中厂", city: "杭州", salary_min: 40000, salary_max: 65000,
    exp_years: 6, education: "本科",
    skills_req: ["sk_judgment", "sk_own", "sk_cross", "sk_mentor"],
    description: "负责技术方向决策与团队建设，推动跨部门协作。要求有完整的项目责任承担经历。",
    is_remote: false, days_ago: 11,
  },
];
