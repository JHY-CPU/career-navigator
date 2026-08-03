/**
 * 降级模式的兜底内容
 *
 * 每个意图提供 JSON 与自然语言两种形态，调用方要 JSON 就给 JSON，
 * 保证下游 Zod 校验能过、页面能正常渲染。
 */

export type MockIntent =
  | "resume_parse"
  | "profile_radar"
  | "career_path"
  | "task_breakdown"
  | "scenario_turn"
  | "scenario_score"
  | "trend_analysis"
  | "companion_chat"
  | "memory_extract"
  | "week_review"
  | "evidence_probe";

type Fixture = (json: boolean) => string;

const j = (v: unknown) => JSON.stringify(v, null, 2);

// ── 简历结构化抽取 ────────────────────────────────────────
const resumeParse: Fixture = (json) => {
  const data = {
    stage: "fresh_grad",
    city: "杭州",
    education: {
      degree: "本科",
      major: "计算机科学与技术",
      grad_year: 2026,
    },
    experience: [
      {
        org_type: "互联网公司",
        role: "前端开发实习生",
        months: 4,
        highlights: ["参与后台管理系统重构", "负责 3 个业务模块的组件开发"],
      },
    ],
    skills_mentioned: ["JavaScript", "React", "Git", "MySQL"],
    notes: "有实习经历但缺少完整项目交付经验，AI 工具使用尚停留在问答层面。",
  };
  return json
    ? j(data)
    : `从你的简历里我读到这些信息：应届本科，计算机专业，杭州，有 4 个月前端实习。技术栈以 ${data.skills_mentioned.join(
        "、"
      )} 为主。${data.notes}`;
};

// ── 能力雷达图 ────────────────────────────────────────────
const profileRadar: Fixture = (json) => {
  const data = {
    radar: {
      hard_skill: 62,
      ai_collab: 45,
      data_literacy: 48,
      communication: 66,
      delivery: 40,
      learning: 74,
      influence: 35,
      irreplaceability: 44,
    },
    strengths: ["学习迁移能力突出", "沟通协作基础良好"],
    gaps: [
      { dimension: "delivery", note: "缺少端到端独立交付的项目证据" },
      { dimension: "ai_collab", note: "AI 使用停留在提问，未形成工作流" },
      { dimension: "influence", note: "尚无对外输出与影响力沉淀" },
    ],
    rationale:
      "依据：教育背景（本科计算机）、4 个月实习经历、技能自评 6 项、目标岗位为前端工程师的市场基准。",
  };
  return json
    ? j(data)
    : `你的能力画像里最亮的是学习迁移（74）和沟通协作（66）。短板集中在项目交付（40）和影响力（35）——前者说明你缺少"从 0 到 1 独立交付"的证据，后者是应届阶段的常态，可以靠输出补上。`;
};

// ── 3-5 年职业路径 ────────────────────────────────────────
const careerPath: Fixture = (json) => {
  const data = {
    title: "前端工程师 → 全栈方向 → AI 应用工程师",
    horizon_years: 3,
    narrative:
      "你的底子在前端，但单纯的界面实现正在被 AI 大幅压缩。三年内值得走的路是：先把交付能力补实，再向「能独立端到端做出 AI 应用」迁移——这是目前供给最少、也最难被替代的位置。",
    phases: [
      {
        seq: 1,
        title: "补齐交付证据",
        start_month: 0,
        end_month: 9,
        goal: "独立完成 2 个可上线项目，形成完整的交付闭环能力",
        milestones: [
          { title: "上线一个有真实用户的小工具", metric: "≥50 名真实用户" },
          { title: "掌握工程化全流程", metric: "独立完成 CI/CD 配置" },
        ],
      },
      {
        seq: 2,
        title: "向全栈延伸",
        start_month: 9,
        end_month: 22,
        goal: "具备后端与数据能力，能独立承担完整需求",
        milestones: [
          { title: "独立交付含后端的完整功能", metric: "3 个需求端到端负责" },
          { title: "建立数据意识", metric: "能用埋点数据驱动一次产品决策" },
        ],
      },
      {
        seq: 3,
        title: "切入 AI 应用工程",
        start_month: 22,
        end_month: 36,
        goal: "成为团队里「最懂怎么把 AI 用进产品」的人",
        milestones: [
          { title: "落地一个 RAG 或 Agent 应用", metric: "进入生产环境" },
          { title: "形成对外影响力", metric: "技术文章或分享 ≥5 次" },
        ],
      },
    ],
    rationale:
      "依据：当前画像（交付 40 / AI 协作 45 为主要缺口）、目标岗位技能基准、AI 应用工程师岗位需求同比 +38% 且供给指数偏低、你可投入时间为每周 10 小时。",
  };
  return json ? j(data) : data.narrative;
};

// ── 学习单元与任务拆解 ────────────────────────────────────
const taskBreakdown: Fixture = (json) => {
  const data = {
    units: [
      {
        title: "工程化与部署基础",
        objective: "能独立把一个项目从本地跑到公网可访问",
        est_hours: 18,
        tasks: [
          {
            title: "把现有项目部署到公网",
            acceptance: "他人可通过链接访问，且配置了自定义域名",
            est_hours: 5,
            difficulty: 2,
          },
          {
            title: "配置 CI 自动构建与测试",
            acceptance: "push 后自动跑测试，失败会拦截合并",
            est_hours: 6,
            difficulty: 3,
          },
        ],
      },
      {
        title: "AI 协作工作流",
        objective: "把 AI 从「问答工具」变成「流程里的一环」",
        est_hours: 14,
        tasks: [
          {
            title: "为自己的开发流程写 3 个可复用提示词模板",
            acceptance: "覆盖代码审查、需求拆解、测试用例生成三类",
            est_hours: 4,
            difficulty: 2,
          },
          {
            title: "做一次「AI 产出纠错」专项练习",
            acceptance: "找出 AI 生成代码中 ≥5 处问题并说明原因",
            est_hours: 3,
            difficulty: 3,
          },
        ],
      },
    ],
  };
  return json
    ? j(data)
    : `这个阶段拆成两个学习单元：工程化与部署（18 小时）、AI 协作工作流（14 小时）。每个单元下面挂具体任务，都有可验收的标准，不是「学一下」这种没法判定完成的说法。`;
};

// ── 场景模拟：对手角色的一轮回应 ──────────────────────────
const scenarioTurn: Fixture = (json) => {
  const reply =
    "了解。但我这边时区比你晚 7 小时，你说的「今天下班前」对我来说是深夜。能不能明确一下：这个接口联调的最晚截止时间按哪个时区算？另外你提到的那份文档我没收到，是在哪个渠道发的？";
  return json
    ? j({ reply, role: "海外同事 Alex", emotion: "neutral", turn_hint: "对方在追问具体时间基准，注意给出明确的时区与渠道" })
    : reply;
};

// ── 场景模拟：评分报告 ────────────────────────────────────
const scenarioScore: Fixture = (json) => {
  const data = {
    scores: {
      clarity: 72,
      empathy: 65,
      structure: 58,
      outcome: 61,
    },
    summary:
      "整体沟通意图清晰，但在异步协作里最关键的「消除歧义」上有明显失分：你用了 3 次相对时间表述（今天、尽快、下班前），对跨时区协作者都是无效信息。",
    per_turn: [
      {
        turn: 1,
        quote: "麻烦今天下班前把接口联调完",
        issue: "相对时间 + 未指定时区，对方无法换算",
        rewrite:
          "请在北京时间 3 月 12 日 18:00（对应你所在时区 3 月 12 日 11:00）前完成接口联调。",
      },
      {
        turn: 2,
        quote: "文档我发你了",
        issue: "未说明渠道与位置，制造了一次不必要的往返",
        rewrite: "文档已上传到共享盘 /specs/api-v2.md，如果打不开我再贴一份到邮件。",
      },
    ],
    dimension_updates: {
      communication: 3,
      delivery: 1,
    },
    next_suggestion: "下次异步沟通前，先自检三件事：绝对时间、明确渠道、可验收的完成标准。",
  };
  return json
    ? j(data)
    : `这一场得分：表达清晰 72，共情 65，结构 58，结果导向 61。${data.summary}`;
};

// ── 职业趋势分析 ──────────────────────────────────────────
const trendAnalysis: Fixture = (json) => {
  const data = {
    highlights: [
      {
        role: "AI 应用工程师",
        demand_trend: 0.38,
        note: "需求同比增长明显，但供给指数偏低，是当前窗口期最大的岗位",
      },
      {
        role: "前端工程师",
        demand_trend: -0.06,
        note: "基础界面实现类需求收缩，但「前端 + AI 应用」的复合岗位在增长",
      },
      {
        role: "数据分析师",
        demand_trend: 0.12,
        note: "取数类工作被 AI 替代较多，业务洞察类需求上升",
      },
    ],
    skill_gaps: [
      { skill: "RAG 与向量检索", gap: 32 },
      { skill: "提示词工程与评测", gap: 27 },
      { skill: "端到端交付", gap: 21 },
    ],
    caution:
      "以上为参考公开行业报告构造的模拟数据，用于演示分析逻辑，不代表真实市场统计结论。",
  };
  return json
    ? j(data)
    : `当前最值得关注的变化：AI 应用工程师需求同比 +38% 而供给不足；纯界面实现类的前端需求在收缩，但「前端 + AI」的复合岗位在涨。技能缺口最大的三项是 RAG 与向量检索、提示词工程与评测、端到端交付。`;
};

// ── 陪伴对话 ──────────────────────────────────────────────
// 同样不引用具体数字：原来这段写「你连续打卡 9 天了」，
// 而用户真实连续天数可能是 1 天，说出来就露馅了。
// 降级模式下宁可说得笼统，也不要说错。
const companionChat: Fixture = (json) => {
  const reply =
    "先别急着自我否定。完不成任务这件事，原因不同处理方式完全不一样——" +
    "是这周时间被别的事挤掉了，还是卡在某个具体的点上过不去？\n\n" +
    "如果是前者，下周把量调小一点就行；如果是后者，那要往前找一步，" +
    "看是不是缺了什么前置的东西。你觉得是哪种？\n\n" +
    "（当前为降级模式，未配置模型 Key，这是本地兜底回复）";
  return json
    ? j({
        reply,
        emotion_detected: "frustrated",
        memory_candidates: [],
      })
    : reply;
};

// ── 记忆提炼 ──────────────────────────────────────────────
// 刻意返回空数组：降级模式下没有真实理解能力，硬造记忆会污染
// 后续所有建议，而记忆一旦写错用户不一定会去检查。宁可不记。
const memoryExtract: Fixture = (json) =>
  json
    ? j({ memories: [] })
    : "降级模式下不做记忆提炼，避免记入不准确的信息。";

// ── 周复盘 ────────────────────────────────────────────────
// 刻意不写具体数字。降级文案编出「完成 2 个、打卡 5 天」这类数据，
// 会和页面上真实统计面板的数字直接矛盾（实测出现过一边显示完成率 0%、
// 一边文案说 67%）。两个数字并排摆着，用户会不信任整个系统。
// 所以这里只讲方法论，把数字交给面板。
const weekReview: Fixture = (json) => {
  const data = {
    summary:
      "当前为降级模式，无法生成针对你本周数据的个性化复盘。" +
      "本周的真实统计见上方数据面板，难度调整建议也已按实际完成率算出。\n\n" +
      "复盘时值得自问三件事：完不成的任务是时间不够还是卡在具体某个点上（前者调节奏，后者补前置知识）；" +
      "实际工时和预估差多少（长期偏乐观说明拆解还不够细）；" +
      "有没有连续几天标记同一种情绪（那通常指向一个没被处理的卡点）。",
    highlight: "—",
    concern: "配置模型 Key 后，这里会给出针对你本周具体数据的分析。",
  };
  return json ? j(data) : data.summary;
};

// ── 证据追问 ──────────────────────────────────────────────
// 兜底也只出问题不代写，与真实模型的行为约束保持一致
const evidenceProbe: Fixture = (json) => {
  const data = {
    questions: [
      {
        question: "这件事里哪一部分是你独立做的，哪部分是协作完成的？",
        why: "面试官需要区分个人贡献与团队成果",
      },
      {
        question: "当时有哪几个可选方案，你为什么排除了其他的？",
        why: "取舍依据比做了什么更能体现判断力",
      },
      {
        question: "结果用什么指标衡量？改动前后各是多少？",
        why: "没有数字的结果在面试里几乎无法被采信",
      },
    ],
    vagueSpots: [],
    readiness: "thin",
  };
  return json
    ? j(data)
    : "当前为降级模式，仅给出通用追问。配置模型 Key 后会针对你的草稿逐句指出问题。";
};

export const MOCK_FIXTURES: Record<MockIntent, Fixture> = {
  resume_parse: resumeParse,
  profile_radar: profileRadar,
  career_path: careerPath,
  task_breakdown: taskBreakdown,
  scenario_turn: scenarioTurn,
  scenario_score: scenarioScore,
  trend_analysis: trendAnalysis,
  companion_chat: companionChat,
  memory_extract: memoryExtract,
  week_review: weekReview,
  evidence_probe: evidenceProbe,
};
