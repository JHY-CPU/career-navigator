/**
 * 霍兰德职业兴趣测评（RIASEC）简版
 *
 * 12 题，每维 2 题，1-5 分。刻意做短：完整版 60 题在演示场景下没人会填完，
 * 而兴趣维度只是画像的一个输入，不需要心理测量学级别的精度。
 * 界面上会明示这是简版、仅供参考。
 */

export const RIASEC_TYPES = {
  r: { key: "r", name: "实践型", en: "Realistic", desc: "偏好动手操作、与具体事物打交道" },
  i: { key: "i", name: "研究型", en: "Investigative", desc: "偏好分析、探究、解决抽象问题" },
  a: { key: "a", name: "艺术型", en: "Artistic", desc: "偏好创造性表达与非结构化环境" },
  s: { key: "s", name: "社会型", en: "Social", desc: "偏好帮助、教导、与人协作" },
  e: { key: "e", name: "企业型", en: "Enterprising", desc: "偏好影响他人、推动事情发生" },
  c: { key: "c", name: "常规型", en: "Conventional", desc: "偏好秩序、规范与可预期的流程" },
} as const;

export type RiasecKey = keyof typeof RIASEC_TYPES;

export const RIASEC_KEYS = Object.keys(RIASEC_TYPES) as RiasecKey[];

export interface RiasecQuestion {
  id: string;
  dim: RiasecKey;
  text: string;
}

export const RIASEC_QUESTIONS: RiasecQuestion[] = [
  { id: "q1", dim: "i", text: "遇到不懂的问题，我会忍不住一直查到搞明白为止" },
  { id: "q2", dim: "s", text: "别人遇到困难时，我会主动过去帮忙" },
  { id: "q3", dim: "c", text: "我喜欢把事情整理得井井有条、有清晰的流程" },
  { id: "q4", dim: "e", text: "我愿意站出来说服大家采纳我的方案" },
  { id: "q5", dim: "a", text: "我更喜欢做没有标准答案、可以自由发挥的事" },
  { id: "q6", dim: "r", text: "比起讨论方案，我更想直接上手把东西做出来" },
  { id: "q7", dim: "i", text: "我对「为什么会这样」比「该怎么做」更感兴趣" },
  { id: "q8", dim: "s", text: "把一件事讲到别人真正听懂，会让我很有成就感" },
  { id: "q9", dim: "c", text: "规则明确、责任清楚的环境让我更安心" },
  { id: "q10", dim: "e", text: "我希望自己的工作能直接影响结果和数字" },
  { id: "q11", dim: "a", text: "我常有一些别人没想到的点子" },
  { id: "q12", dim: "r", text: "我喜欢看到自己做出来的东西真的能用起来" },
];

export type RiasecAnswers = Record<string, number>;
export type RiasecScores = Record<RiasecKey, number>;

/** 把 1-5 的作答换算成各维 0-100 分 */
export function scoreRiasec(answers: RiasecAnswers): RiasecScores {
  const buckets = Object.fromEntries(
    RIASEC_KEYS.map((k) => [k, { sum: 0, n: 0 }])
  ) as Record<RiasecKey, { sum: number; n: number }>;

  for (const q of RIASEC_QUESTIONS) {
    const raw = answers[q.id];
    if (typeof raw !== "number" || raw < 1 || raw > 5) continue;
    buckets[q.dim].sum += raw;
    buckets[q.dim].n += 1;
  }

  const out = {} as RiasecScores;
  for (const k of RIASEC_KEYS) {
    const b = buckets[k];
    // 未作答的维度给中位值 50，避免图形塌陷造成误读
    out[k] = b.n === 0 ? 50 : Math.round(((b.sum / b.n - 1) / 4) * 100);
  }
  return out;
}

/** 取前三高的兴趣维度，构成霍兰德代码（如 IES） */
export function topRiasec(scores: RiasecScores, n = 3): RiasecKey[] {
  return [...RIASEC_KEYS]
    .sort((a, b) => scores[b] - scores[a])
    .slice(0, n);
}

export function riasecCode(scores: RiasecScores): string {
  return topRiasec(scores)
    .map((k) => RIASEC_TYPES[k].en[0])
    .join("");
}
