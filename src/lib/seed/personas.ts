/**
 * 演示人设
 *
 * 覆盖赛题关注的三类典型用户：在校生、职场新人、转型期从业者。
 * 一键登录任意人设即可看到完整的画像、路径与进度，
 * 不必现场花十分钟填表单。
 *
 * 声明：全部为虚构人物与模拟数据，不含任何真实个人信息。
 */
import type { DimensionKey } from "@/lib/domain/dimensions";

export interface PersonaSeed {
  key: string;
  email: string;
  displayName: string;
  tagline: string;
  companionPersona: "coach" | "friend" | "mentor";
  stage: string;
  ageBand: string;
  city: string;
  education: {
    degree: string;
    school_tier: string;
    major: string;
    grad_year: number;
  };
  experience: Array<{
    org_type: string;
    role: string;
    months: number;
    highlights: string[];
  }>;
  /** RIASEC 霍兰德兴趣六维 0~100 */
  interests: { r: number; i: number; a: number; s: number; e: number; c: number };
  constraints: {
    weekly_hours: number;
    budget_yuan: number;
    relocate: boolean;
    note: string;
  };
  targetRoleId: string;
  targetNote: string;
  radar: Record<DimensionKey, number>;
  /** 已有的技能自评 [技能id, 分数] */
  skills: Array<[string, number]>;
  /** 技能自评距今多少个月，用于演示半衰期衰减 */
  skillAssessedMonthsAgo?: number;
  rawResume: string;
}

export const PERSONA_SEEDS: PersonaSeed[] = [
  {
    key: "student",
    email: "demo.student@example.com",
    displayName: "林小雨",
    tagline: "大三在校生 · 迷茫期",
    companionPersona: "friend",
    stage: "student",
    ageBand: "18-22",
    city: "武汉",
    education: {
      degree: "本科在读",
      school_tier: "双非一本",
      major: "信息管理与信息系统",
      grad_year: 2027,
    },
    experience: [
      {
        org_type: "校内实验室",
        role: "学生助理",
        months: 6,
        highlights: ["协助整理调研数据", "用 Excel 做过一份报告"],
      },
    ],
    interests: { r: 35, i: 72, a: 45, s: 58, e: 40, c: 66 },
    constraints: {
      weekly_hours: 12,
      budget_yuan: 300,
      relocate: true,
      note: "课程压力中等，希望优先用免费资源",
    },
    targetRoleId: "role_da_biz",
    targetNote: "想做和数据相关的工作，但不确定是分析师还是产品方向",
    radar: {
      hard_skill: 32,
      ai_collab: 38,
      data_literacy: 41,
      communication: 55,
      delivery: 22,
      learning: 68,
      influence: 18,
      irreplaceability: 30,
    },
    skills: [
      ["sk_sql", 35],
      ["sk_viz", 40],
      ["sk_selflearn", 68],
      ["sk_write", 45],
      ["sk_prompt", 38],
      // 目标岗位（业务分析师）要求的其余技能：在校生水平低但非零
      ["sk_metrics", 18],
      ["sk_ab", 12],
      ["sk_domain", 22],
      ["sk_cross", 40],
    ],
    // 学期初做过一次自评，之后忙课程没再更新
    skillAssessedMonthsAgo: 5,
    rawResume:
      "信息管理与信息系统专业大三学生。课程涉及数据库、管理信息系统。在校内实验室做过半年学生助理，负责整理调研问卷数据并做成报告。会基础 SQL 和 Excel，用过 ChatGPT 写作业。参加过一次校级数据分析比赛，未获奖。目前对未来方向比较迷茫，不知道该往哪个岗位准备。",
  },
  {
    key: "newgrad",
    email: "demo.newgrad@example.com",
    displayName: "陈知行",
    tagline: "前端新人 · 一年经验",
    companionPersona: "coach",
    stage: "junior",
    ageBand: "23-27",
    city: "杭州",
    education: {
      degree: "本科",
      school_tier: "普通一本",
      major: "计算机科学与技术",
      grad_year: 2025,
    },
    experience: [
      {
        org_type: "互联网公司",
        role: "前端开发工程师",
        months: 13,
        highlights: [
          "负责后台管理系统 4 个业务模块",
          "参与一次组件库重构",
          "日常用 AI 辅助写代码但没形成方法",
        ],
      },
    ],
    interests: { r: 62, i: 70, a: 40, s: 45, e: 38, c: 55 },
    constraints: {
      weekly_hours: 10,
      budget_yuan: 2000,
      relocate: false,
      note: "工作日加班较多，主要靠周末投入",
    },
    targetRoleId: "role_ai_app",
    targetNote: "担心前端被 AI 替代，想转 AI 应用方向但不知道从哪切入",
    radar: {
      hard_skill: 62,
      ai_collab: 45,
      data_literacy: 40,
      communication: 58,
      delivery: 48,
      learning: 70,
      influence: 25,
      irreplaceability: 42,
    },
    skills: [
      ["sk_js", 68],
      ["sk_react", 66],
      ["sk_git", 60],
      ["sk_node", 35],
      ["sk_db", 32],
      ["sk_devops", 28],
      ["sk_prompt", 48],
      ["sk_rag", 12],
      ["sk_own", 45],
      ["sk_cross", 55],
      // 目标岗位（AI 应用工程师）要求的其余技能：
      // 「有听过、试过，但没成体系」是这个阶段的真实状态
      ["sk_python", 30],
      ["sk_agent", 10],
      ["sk_ai_eval", 8],
      ["sk_ai_review", 35],
      ["sk_ai_boundary", 25],
    ],
    // 入职时评过一次，一年多没动——AI 类技能半衰期只有 18-20 个月，
    // 这一年的空窗刚好能演示衰减预警
    skillAssessedMonthsAgo: 11,
    rawResume:
      "计算机专业本科毕业，目前在一家互联网公司做前端开发，工作 13 个月。主要负责后台管理系统开发，用 React + TypeScript，参与过组件库重构。会用 Git 协作，能独立完成模块级需求，但完整项目从设计到上线的经验较少，部署一直是别人配的。平时会用 AI 帮忙写代码和查错，但基本是有问题才问，没有固定方法。最近很焦虑，感觉纯写页面的工作以后可能不需要这么多人，想往 AI 相关方向转但不知道该学什么、从哪开始。",
  },
  {
    key: "shifter",
    email: "demo.shifter@example.com",
    displayName: "苏澜",
    tagline: "内容运营 · 转型期",
    companionPersona: "mentor",
    stage: "transition",
    ageBand: "28-33",
    city: "成都",
    education: {
      degree: "本科",
      school_tier: "普通本科",
      major: "新闻传播学",
      grad_year: 2019,
    },
    experience: [
      {
        org_type: "消费品公司",
        role: "内容运营",
        months: 42,
        highlights: [
          "负责品牌新媒体矩阵，累计产出 400+ 篇内容",
          "策划过 3 次单篇破 10 万阅读的传播",
          "自学过 SQL，能自己拉基础数据",
        ],
      },
      {
        org_type: "MCN 机构",
        role: "内容策划",
        months: 18,
        highlights: ["负责账号选题与脚本", "带过 2 名实习生"],
      },
    ],
    interests: { r: 28, i: 60, a: 72, s: 68, e: 62, c: 48 },
    constraints: {
      weekly_hours: 8,
      budget_yuan: 5000,
      relocate: false,
      note: "有家庭责任，时间碎片化，需要能随时中断续上的学习方式",
    },
    targetRoleId: "role_ai_pm",
    targetNote:
      "内容生产被 AI 冲击很直接，想转到能定义 AI 怎么用的位置，而不是被 AI 替代的位置",
    radar: {
      hard_skill: 30,
      ai_collab: 56,
      data_literacy: 45,
      communication: 76,
      delivery: 62,
      learning: 60,
      influence: 58,
      irreplaceability: 50,
    },
    skills: [
      ["sk_write", 82],
      // 五年跨部门协作是她最硬的资产，与雷达图上沟通 76 保持一致
      ["sk_cross", 76],
      ["sk_domain", 68],
      ["sk_prompt", 62],
      ["sk_sql", 42],
      ["sk_metrics", 48],
      ["sk_viz", 50],
      ["sk_mentor", 55],
      ["sk_scope", 58],
      ["sk_ai_review", 45],
      // 她自己说「用得熟」但「决定不了 AI 怎么用」，
      // 所以人机分工判断有基础认知（38）而效果评测几乎没接触过（15）
      ["sk_ai_boundary", 38],
      ["sk_ai_eval", 15],
    ],
    skillAssessedMonthsAgo: 9,
    rawResume:
      "新闻传播学本科，五年内容运营经验。先在 MCN 做内容策划，后到消费品公司负责品牌新媒体矩阵，累计产出 400 多篇内容，有 3 次单篇破 10 万阅读。带过 2 名实习生。为了自己看数据自学过 SQL，能拉基础报表。这两年明显感觉到生成式 AI 对内容岗的冲击，同岗位招聘要求变了，人数也在缩。我用 AI 挺熟，但意识到「用得熟」和「能决定 AI 怎么用」是两回事。想转到 AI 产品方向，但没有技术背景，也不清楚自己的内容与用户理解经验还值不值钱。孩子还小，能投入的时间很碎。",
  },
];
