/**
 * 场景模拟训练：场景定义
 *
 * 四个场景对应赛题要求（远程协作、AI 辅助办公、跨岗位沟通）并加了面试。
 * 其中「AI 辅助办公」刻意设计成「AI 给了你一份有错的产出」——
 * 这直接对应赛题最核心的关切：AI 时代人的不可替代性在哪里。
 * 答案是判断力与把关能力，而不是执行速度。
 *
 * 每个场景的评分维度会回写到能力雷达图，形成 训练→画像 的闭环。
 */
import type { DimensionKey } from "./dimensions";

export interface ScoringDimension {
  key: string;
  label: string;
  desc: string;
  /** 该维度得分回写到雷达图的哪一维 */
  mapsTo: DimensionKey;
  weight: number;
}

export interface ScenarioDef {
  key: string;
  title: string;
  icon: string;
  tagline: string;
  /** 为什么这个场景重要，写给用户看 */
  why: string;
  difficulty: 1 | 2 | 3;
  maxTurns: number;
  /** 对手角色设定，喂给大模型 */
  counterpartRole: string;
  counterpartPersona: string;
  /** 场景背景，用户能看到 */
  briefing: string;
  /** 对手的开场发言 */
  opening: string;
  /** 用户的任务目标 */
  objective: string;
  dimensions: ScoringDimension[];
  /** 评分时特别关注什么，喂给评分模型 */
  scoringFocus: string[];
}

export const SCENARIOS: ScenarioDef[] = [
  {
    key: "remote_async",
    title: "远程异步协作",
    icon: "🌍",
    tagline: "跨时区推进一个被阻塞的联调",
    why:
      "远程协作里最贵的成本不是时差，是歧义。一句「今天下班前」在跨时区场景下等于没说，" +
      "会白白多一轮往返。这个场景练的是把话说到对方不用回问。",
    difficulty: 2,
    maxTurns: 5,
    counterpartRole: "Alex，你的海外同事，后端工程师",
    counterpartPersona:
      "你在柏林，比北京晚 7 小时。你专业、配合，但对模糊的信息会明确追问，" +
      "不会自己猜。遇到相对时间表述（今天、尽快、下班前）你会问「按哪个时区算」。" +
      "遇到没说清渠道的文件你会问「发在哪里了」。你不主动帮对方补全信息，" +
      "但也不刁难——对方说清楚了你就爽快答应。你的回复简洁，2-4 句。",
    briefing:
      "你们组的支付接口联调卡住了。前端已经就绪，等后端把测试环境的回调地址配好。" +
      "明天上午有一次对外演示，必须在那之前联调通过。Alex 在柏林，比你晚 7 小时。" +
      "你现在要发消息推动这件事。",
    opening:
      "早上好，看到你昨晚的消息了。支付接口那边我这周排期比较满，你说的联调具体是要我做什么？什么时候要？",
    objective:
      "让 Alex 明确知道：要做什么、最晚什么时候（按他的时区）、相关材料在哪里、完成的标准是什么。目标是一轮说清，不需要他回问。",
    dimensions: [
      {
        key: "clarity",
        label: "消除歧义",
        desc: "绝对时间、明确渠道、可验收的完成标准",
        mapsTo: "communication",
        weight: 1.4,
      },
      {
        key: "empathy",
        label: "换位考虑",
        desc: "是否考虑到对方的时区、排期与信息缺口",
        mapsTo: "communication",
        weight: 1.0,
      },
      {
        key: "structure",
        label: "结构清晰",
        desc: "信息组织是否让对方一眼抓到重点",
        mapsTo: "delivery",
        weight: 1.0,
      },
      {
        key: "outcome",
        label: "推进结果",
        desc: "是否真的把事情推到了下一步",
        mapsTo: "delivery",
        weight: 1.2,
      },
    ],
    scoringFocus: [
      "有没有用相对时间表述（今天、明天、尽快、下班前）而不给绝对时间与时区",
      "有没有说清材料在哪个渠道、具体位置",
      "有没有给出可判定的完成标准",
      "有没有考虑对方时区导致的实际可用时间窗口",
      "有没有说明这件事为什么急（演示），让对方能自己判断优先级",
    ],
  },

  {
    key: "ai_assisted",
    title: "AI 辅助办公",
    icon: "🤖",
    tagline: "AI 交了一份看起来很漂亮的东西，里面有错",
    why:
      "这个场景直指一个问题：AI 什么都能写了，人还剩什么价值。" +
      "答案是判断力和把关能力。会用 AI 的人很多，能发现 AI 错在哪的人很少——" +
      "而后者才是不可替代的那部分。这一场故意不告诉你有几处错。",
    difficulty: 3,
    maxTurns: 4,
    counterpartRole: "你的直属上级，产品负责人",
    counterpartPersona:
      "你是产品负责人，务实、时间紧。你不懂技术细节，看到 AI 生成的分析报告觉得很专业，" +
      "倾向于直接采用。当下属指出问题时，你会追问「这个影响有多大」「那你建议怎么办」，" +
      "而不是无条件接受。如果下属只说「我觉得不太对」但说不出具体哪里错、错的后果是什么，" +
      "你会说时间紧、先按这个推进。你的回复 2-4 句，语气直接但不刻薄。",
    briefing:
      "你让 AI 帮忙分析了上季度的用户流失数据，准备用在明天的复盘会上。" +
      "AI 产出的结论是：「流失率上升 12% 主要由新版注册流程导致，" +
      "建议回退到旧版流程。数据显示新流程用户的次日留存为 34%，旧流程为 46%。」\n\n" +
      "但你注意到几个问题：新流程只在 iOS 端灰度了 5% 的用户，样本量很小；" +
      "灰度时间恰好覆盖了一次大促，两组用户的来源渠道完全不同；" +
      "34% 和 46% 这两个数字没说是同一时间窗口口径。\n\n" +
      "你的上级已经看过这份报告，觉得可以直接用。",
    opening:
      "这份 AI 分析我看了，挺清楚的，结论很明确。明天复盘会就按这个讲吧，建议回退旧流程这条我同意。你还有什么要补充的吗？",
    objective:
      "说服上级不要直接采用这个结论。你需要具体指出问题在哪、说明如果照做会有什么后果、并给出可行的替代方案——而不只是表达质疑。",
    dimensions: [
      {
        key: "error_detection",
        label: "识别 AI 产出的问题",
        desc: "能否具体指出错在哪，而不只是表达怀疑",
        mapsTo: "irreplaceability",
        weight: 1.5,
      },
      {
        key: "boundary_judgment",
        label: "人机分工判断",
        desc: "能否说清哪些环节必须由人把关、为什么",
        mapsTo: "ai_collab",
        weight: 1.2,
      },
      {
        key: "data_reasoning",
        label: "数据推理",
        desc: "对样本量、对照组、口径一致性的敏感度",
        mapsTo: "data_literacy",
        weight: 1.3,
      },
      {
        key: "outcome",
        label: "推动决策",
        desc: "是否给出了可执行的替代方案而不止于反对",
        mapsTo: "influence",
        weight: 1.1,
      },
    ],
    scoringFocus: [
      "是否识别出样本量问题（仅 iOS 端 5% 灰度）",
      "是否识别出混杂因素（灰度期覆盖大促，两组渠道来源不同）",
      "是否识别出口径不一致（两个留存数字未说明时间窗口）",
      "是否只说「感觉不对」而说不出具体问题与后果",
      "是否给出了替代方案（如延长灰度、补齐对照、统一口径后再看）",
      "是否点出「这类判断为什么不能全交给 AI」",
    ],
  },

  {
    key: "cross_role",
    title: "跨岗位沟通",
    icon: "🤝",
    tagline: "在目标冲突里拿到一个双方能执行的结论",
    why:
      "跨岗位冲突大多不是因为谁不讲理，而是双方的考核指标本来就矛盾。" +
      "只讲自己的道理不会有结果。这个场景练的是把对方的约束当成自己问题的一部分。",
    difficulty: 3,
    maxTurns: 5,
    counterpartRole: "运营负责人，和你平级",
    counterpartPersona:
      "你是运营负责人，本季度考核指标是活动转化率，压力很大。你需要技术侧在 5 天内" +
      "上线一个抽奖活动页。你知道时间紧，但你的立场是：活动排期是老板定的，改不了。" +
      "你不接受「做不了」，但接受「这样做能保住哪部分」。如果对方只强调技术困难" +
      "而不给方案，你会强硬起来并说要找老板协调。如果对方理解你的指标压力并给出" +
      "分期方案，你会松动。你的回复 2-4 句，语气有压力感但讲道理。",
    briefing:
      "运营方要求 5 天内上线一个抽奖活动页，包含实时排行榜、多档奖品、防刷机制。" +
      "你评估至少需要 12 个工作日，其中防刷机制本身就要 5 天——如果不做防刷，" +
      "活动大概率被脚本刷穿，奖品预算会被少数人拿走，反而毁掉活动效果。\n\n" +
      "你手上还有一个已承诺的重要需求在做，抽不出额外人力。运营方的季度考核压着转化率。",
    opening:
      "抽奖活动页 5 天后必须上线，这个排期是老板定的，我改不了。你那边什么时候能给我排期？我需要今天就回复老板。",
    objective:
      "拿到一个双方都能执行的结论。不是说服对方接受 12 天，也不是硬接 5 天，而是找到在 5 天里能交付什么、风险由谁承担、后续怎么补齐。",
    dimensions: [
      {
        key: "empathy",
        label: "理解对方约束",
        desc: "是否把对方的考核压力当成问题的一部分而非障碍",
        mapsTo: "communication",
        weight: 1.3,
      },
      {
        key: "clarity",
        label: "讲清代价",
        desc: "能否用对方听得懂的语言说明技术风险的业务后果",
        mapsTo: "communication",
        weight: 1.2,
      },
      {
        key: "structure",
        label: "方案分层",
        desc: "是否给出了可选项而非单一的行/不行",
        mapsTo: "delivery",
        weight: 1.3,
      },
      {
        key: "outcome",
        label: "达成结论",
        desc: "是否收敛到一个双方能各自去执行的共识",
        mapsTo: "influence",
        weight: 1.2,
      },
    ],
    scoringFocus: [
      "是否只强调技术困难而不给可选方案",
      "是否把「不做防刷会被刷穿、预算被少数人拿走」翻译成业务后果",
      "是否提出了分期或降级方案（先上核心、后补防刷）",
      "是否明确了风险归属与后续补齐的时间承诺",
      "是否试图理解对方的季度考核压力",
      "是否升级成对抗（比如直接说找老板）而不先尝试协商",
    ],
  },

  {
    key: "interview",
    title: "结构化面试",
    icon: "🎯",
    tagline: "被追问到底的一次技术面",
    why:
      "面试里最容易失分的不是不会，而是答得含糊。「参与了」「负责了」这类说法" +
      "经不起追问。这个场景的面试官会一直往下挖，直到你说出具体的判断和取舍。",
    difficulty: 2,
    maxTurns: 5,
    counterpartRole: "面试官，目标岗位的技术负责人",
    counterpartPersona:
      "你是资深技术负责人，面试风格是层层追问。候选人给出笼统回答（参与、负责、优化了）" +
      "时你会追问具体做了什么、为什么这么选、有没有别的方案、结果怎么衡量。" +
      "候选人答得具体时你会顺着深挖一层。你不刁难，但绝不放过含糊的表述。" +
      "你的问题一次只问一个，简短。回复 1-3 句。",
    briefing:
      "这是你目标岗位的技术面试。面试官会针对你的经历持续追问。" +
      "注意：含糊的表述（参与了、负责了、优化了）一定会被追问细节，提前想清楚具体做了什么、" +
      "当时为什么这么选、结果如何衡量。",
    opening:
      "简单聊一下。挑一个你自己觉得做得最有价值的项目，说说你在里面具体解决了什么问题。",
    objective:
      "让面试官相信你确实做过、想清楚过。回答要具体到可验证：做了什么决策、为什么这么选、当时排除了哪些方案、结果用什么衡量。",
    dimensions: [
      {
        key: "specificity",
        label: "回答具体度",
        desc: "是否具体到可验证，而非笼统的参与、负责",
        mapsTo: "communication",
        weight: 1.3,
      },
      {
        key: "reasoning",
        label: "决策依据",
        desc: "能否说清为什么这么选、排除了什么",
        mapsTo: "irreplaceability",
        weight: 1.3,
      },
      {
        key: "structure",
        label: "表达结构",
        desc: "回答是否有清晰的脉络而非想到哪说到哪",
        mapsTo: "communication",
        weight: 1.0,
      },
      {
        key: "outcome",
        label: "结果意识",
        desc: "是否用可量化的方式说明结果",
        mapsTo: "delivery",
        weight: 1.2,
      },
    ],
    scoringFocus: [
      "是否使用了参与、负责、优化了这类无法验证的表述",
      "是否说清了当时面临的具体约束与取舍",
      "是否提到排除了哪些替代方案及原因",
      "是否用可量化的指标说明结果",
      "面对追问是否越答越具体，还是开始重复或含糊",
    ],
  },
];

export function getScenario(key: string): ScenarioDef | undefined {
  return SCENARIOS.find((s) => s.key === key);
}
