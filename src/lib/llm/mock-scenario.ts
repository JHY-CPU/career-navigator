/**
 * 降级模式下的场景对手：上下文感知
 *
 * 问题：原来对手的回复是一段固定文案，不看用户说了什么。
 * 用户已经给了「北京时间 3 月 12 日 18:00，对应柏林 11:00」，
 * 对手还在问「按哪个时区算」——演示时这种自相矛盾很扎眼。
 *
 * 做法：不追求真正的语义理解（那需要模型），而是检查用户这轮
 * 有没有覆盖该场景要求的几个关键点，只追问真正缺失的那些。
 * 这足以让对手的反应和用户的输入对得上。
 *
 * 边界：这是降级兜底，不是替代模型。它能做到「不说错话」，
 * 做不到「有洞察」。界面上标了「降级模式」，不冒充真实能力。
 */

export interface ScenarioProbe {
  key: string;
  /** 检查点：用户是否覆盖了这一项 */
  label: string;
  test: (text: string) => boolean;
  /** 未覆盖时对手的追问 */
  ask: string;
}

/** 场景通用：把用户文本规整后再匹配 */
function norm(text: string): string {
  return text.replace(/\s+/g, "");
}

const PROBES: Record<string, ScenarioProbe[]> = {
  // ── 远程异步协作 ────────────────────────────────────────
  remote_async: [
    {
      key: "timezone",
      label: "绝对时间与时区",
      test: (t) =>
        /(北京时间|utc|gmt|柏林时间|当地时间|你那边.{0,6}(点|时))/i.test(t) ||
        // 给了具体日期加钟点也算，如「3 月 12 日 18:00」
        /\d{1,2}\s*[月/-]\s*\d{1,2}.{0,8}\d{1,2}\s*[:：]\s*\d{2}/.test(t),
      ask: "你说的截止时间是按哪个时区算的？我这边比你晚 7 小时，写「今天下班前」我没法判断。",
    },
    {
      key: "channel",
      label: "材料所在渠道",
      test: (t) =>
        /(共享盘|网盘|邮件|邮箱|群里|文档链接|https?:\/\/|仓库|repo|confluence|飞书|钉钉|路径|目录)/i.test(
          t
        ),
      ask: "你提到的文档我没收到，是发在哪个渠道了？给个具体位置我去拿。",
    },
    {
      key: "acceptance",
      label: "可验收的完成标准",
      test: (t) =>
        /(算完成|完成标准|验收|能跑通|跑通一笔|能收到|返回成功|测试通过|标准是)/.test(t),
      ask: "怎么算做完了？我配好回调地址之后，需要我自己验一遍还是你来验？",
    },
    {
      key: "why_urgent",
      label: "为什么急",
      test: (t) => /(演示|demo|上线|发布|客户|评审|会议|deadline|截止是因为)/i.test(t),
      ask: "这个为什么卡这么紧？我这周排期挺满，得知道优先级怎么排。",
    },
  ],

  // ── AI 辅助办公 ─────────────────────────────────────────
  ai_assisted: [
    {
      key: "sample_size",
      label: "样本量问题",
      test: (t) => /(样本|灰度|5%|百分之五|量太小|不够多|统计显著|噪声|噪音)/.test(t),
      ask: "你说不能直接用，具体是数据哪里有问题？我看那两个留存数字差挺多的。",
    },
    {
      key: "confounder",
      label: "混杂因素",
      test: (t) => /(大促|混杂|渠道|来源不同|对照|归因|其他因素|同期)/.test(t),
      ask: "那 34% 和 46% 的差距怎么解释？如果不是流程的问题，还能是什么？",
    },
    {
      key: "metric_definition",
      label: "口径一致性",
      test: (t) => /(口径|时间窗口|t\+1|t\+7|次日|七日|定义不同|统计方式)/i.test(t),
      ask: "这两个数字本身是可比的吧？报告里就是这么写的。",
    },
    {
      key: "alternative",
      label: "替代方案",
      test: (t) => /(建议|方案|先.{0,6}(扩|跑|做)|延长|补齐|重新|再看|分层)/.test(t),
      ask: "那你建议怎么办？明天复盘会我总得有个说法，不能只说这个结论不能用。",
    },
  ],

  // ── 跨岗位沟通 ──────────────────────────────────────────
  cross_role: [
    {
      key: "business_impact",
      label: "把技术风险翻译成业务后果",
      test: (t) => /(刷穿|被刷|预算|奖品|薅|活动效果|转化|白花|数据失真)/.test(t),
      ask: "防刷这个东西对我来说太技术了，不做会怎么样？活动照样能上线吧。",
    },
    {
      key: "phased_plan",
      label: "分期或降级方案",
      test: (t) => /(先上|第一期|分两期|分阶段|降级|最小可用|核心功能|后补)/.test(t),
      ask: "我不接受「做不了」。5 天里你能给我什么？",
    },
    {
      key: "risk_owner",
      label: "风险归属与后续承诺",
      test: (t) => /(风险由|我承担|你确认|书面|同步给|后续.{0,8}(补|完成)|几天内)/.test(t),
      ask: "如果按你说的先上核心功能，出了问题算谁的？我得跟老板交代。",
    },
    {
      key: "empathy",
      label: "理解对方的考核压力",
      test: (t) => /(理解|知道你|季度|考核|指标|压力|你的目标)/.test(t),
      ask: "你们技术总觉得时间不够，但我这个季度的转化率指标压着，这个你得考虑。",
    },
  ],

  // ── 结构化面试 ──────────────────────────────────────────
  interview: [
    {
      key: "specific_action",
      label: "具体做了什么",
      test: (t) => !/^.{0,60}$/.test(norm(t)) && /(我.{0,10}(写|做|设计|搭|改|拆|定))/.test(t),
      ask: "「负责」和「参与」这类说法我没法判断。具体是你写的哪部分，做了什么决定？",
    },
    {
      key: "tradeoff",
      label: "为什么这么选、排除了什么",
      test: (t) => /(因为|考虑到|权衡|取舍|没选|放弃了|对比|方案[ab一二]|另一种)/.test(t),
      ask: "当时为什么选这个方案？有没有考虑过别的做法，为什么排除了？",
    },
    {
      key: "measurable_result",
      label: "可量化的结果",
      test: (t) => /\d+\s*(%|倍|ms|秒|人|次|万|k|台|个)/i.test(t),
      ask: "结果怎么衡量的？有没有具体的数字，比如before/after 的对比。",
    },
    {
      key: "reflection",
      label: "复盘与改进",
      test: (t) => /(现在回头|如果重做|踩过|教训|不足|下次会)/.test(t),
      ask: "现在回头看，这个方案有什么你会改的地方？",
    },
  ],
};

/** 用户已覆盖 / 仍缺失的检查点 */
export function analyzeCoverage(
  scenarioKey: string,
  userText: string
): { covered: string[]; missing: ScenarioProbe[]; total: number } {
  const probes = PROBES[scenarioKey] ?? [];
  const covered: string[] = [];
  const missing: ScenarioProbe[] = [];

  for (const p of probes) {
    if (p.test(userText)) covered.push(p.label);
    else missing.push(p);
  }
  return { covered, missing, total: probes.length };
}

/**
 * 生成对手回复
 *
 * @param turnIndex 从 0 开始，第几轮用户发言
 * @param isLast 是否最后一轮（需要收尾而不是继续追问）
 */
export function buildOpponentReply(
  scenarioKey: string,
  userText: string,
  turnIndex: number,
  isLast: boolean
): string {
  const { covered, missing, total } = analyzeCoverage(scenarioKey, userText);

  // 场景没定义检查点时给一个中性回应，不硬编内容
  if (total === 0) {
    return isLast
      ? "了解了，我按你说的推进。（降级模式，未配置模型 Key）"
      : "明白，你再说说具体的想法。（降级模式，未配置模型 Key）";
  }

  const suffix = "\n\n（降级模式：未配置模型 Key，对手回应由本地规则生成）";

  // 最后一轮：按覆盖度给不同态度的收尾，不再提新问题
  if (isLast) {
    const rate = covered.length / total;
    if (rate >= 0.75) {
      return (
        `行，${covered.slice(0, 2).join("和")}你都说清楚了，我这边没问题，按这个来。` +
        suffix
      );
    }
    if (rate >= 0.4) {
      return (
        `大致清楚了。${
          missing[0] ? `不过${missing[0].label}那块我还有点没底，回头再对一下。` : ""
        }先这样推进吧。` + suffix
      );
    }
    return (
      `说实话我还是有几个点没搞明白${
        missing.length > 0 ? `，主要是${missing.map((m) => m.label).slice(0, 2).join("和")}` : ""
      }。我先按现在的理解做，有问题再找你。` + suffix
    );
  }

  // 中间轮次：只追问真正缺失的，一次问一到两个
  if (missing.length === 0) {
    return (
      `这些我都清楚了${
        covered.length > 0 ? `——${covered.slice(0, 2).join("、")}都有了` : ""
      }。那还有一件事：这中间如果卡住了，我直接找你还是走群里？` + suffix
    );
  }

  const first = missing[0];
  const second = missing[1];
  const ack =
    covered.length > 0
      ? `${covered.slice(0, 2).join("和")}我记下了。`
      : "";

  // 第一轮多问一点，后面逐渐收敛，避免一直被追问显得机械
  const asks =
    turnIndex === 0 && second ? `${first.ask}\n另外，${second.ask}` : first.ask;

  return `${ack}${asks}${suffix}`;
}
