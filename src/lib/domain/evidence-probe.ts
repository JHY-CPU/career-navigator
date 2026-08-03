/**
 * 证据追问引导
 *
 * 刻意不做的事：替用户写产出描述。
 * 面试时被追问「这个具体是你做的哪部分」，AI 编的内容答不上第二层，
 * 反而害了用户。所以这里只出问题，不出答案。
 *
 * 追问的标准来自面试官的实际提问方式：
 *   笼统的表述要被追到具体（「负责了」→ 具体写了哪部分）
 *   结论要被追到依据（「效果更好」→ 怎么衡量的）
 *   选择要被追到排除项（「用了 A」→ 为什么不是 B）
 */
import { z } from "zod";
import { structured } from "@/lib/llm/structured";
import { EVIDENCE_KINDS, type EvidenceKind } from "./evidence";

const ProbeSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().min(5).max(200),
        why: z.string().min(5).max(200),
      })
    )
    .min(1)
    .max(4),
  vagueSpots: z
    .array(
      z.object({
        quote: z.string().max(200),
        issue: z.string().max(200),
      })
    )
    .max(4)
    .default([]),
  readiness: z.enum(["thin", "ok", "solid"]),
});

/**
 * 无法验证的笼统词，附上为什么撑不住追问
 *
 * 这一步不依赖模型：判断「负责了」是否可验证是确定性的，
 * 不需要语义理解。所以两种模式下都跑，模型只在这之上补充语义发现。
 * 原来只写在兜底分支里，结果降级模式下这些明显问题一个都没报出来。
 */
const VAGUE_TERMS: Array<[RegExp, string]> = [
  [/负责(了)?/, "看不出你具体做了哪部分。面试官会追问「哪些是你写的」"],
  [/参与(了)?/, "「参与」可以指任何程度，需要写清你的具体动作"],
  [/(优化|改进)(了)?/, "优化了什么指标？从多少到多少？"],
  [/提升(了)?/, "提升多少？用什么衡量的？"],
  [/(熟悉|掌握|了解)/, "这是自我评价而不是事实，换成你用它做出了什么"],
  [/(大幅|显著|明显)/, "程度副词无法验证，用数字替代"],
  [/多个|若干|一些/, "具体几个？模糊的数量等于没说"],
];

export function detectVagueSpots(
  draft: string
): Array<{ quote: string; issue: string }> {
  const out: Array<{ quote: string; issue: string }> = [];
  for (const [re, issue] of VAGUE_TERMS) {
    const m = draft.match(re);
    if (m) out.push({ quote: m[0], issue });
  }
  return out;
}

/** 本地兜底的追问，按类型给通用但仍然有用的问题 */
function fallbackQuestions(kind: EvidenceKind, draft: string) {
  const def = EVIDENCE_KINDS[kind];
  const base = [
    { question: def.prompt, why: `${def.label}类证据最容易被追问这一点` },
    {
      question: "这件事里哪一部分是你独立做的，哪部分是协作完成的？",
      why: "面试官需要区分个人贡献与团队成果",
    },
  ];
  if (!/\d/.test(draft)) {
    base.push({
      question: "有没有任何可量化的数字能说明结果？",
      why: "没有数字的结果在面试里几乎无法被采信",
    });
  }

  return {
    questions: base.slice(0, 3),
    vagueSpots: [],
    readiness: (draft.length > 200 && /\d/.test(draft) ? "ok" : "thin") as
      | "thin"
      | "ok"
      | "solid",
  };
}

export async function probeQuestions(
  userId: string,
  kind: EvidenceKind,
  draft: string
): Promise<{
  questions: Array<{ question: string; why: string }>;
  vagueSpots: Array<{ quote: string; issue: string }>;
  readiness: "thin" | "ok" | "solid";
  readinessLabel: string;
  notice: string;
  degraded: boolean;
}> {
  const def = EVIDENCE_KINDS[kind];

  const system =
    `你是资深面试官，正在帮候选人打磨一条经历描述，让它经得起追问。\n\n` +
    `证据类型：${def.label}（${def.hint}）\n\n` +
    `你的任务只有两件：\n` +
    `1. 指出草稿里无法验证的笼统表述（如「负责了」「优化了」「提升了效果」），\n` +
    `   引用原文片段并说明为什么撑不住追问。\n` +
    `2. 提出 2-4 个你作为面试官真的会问的问题。\n\n` +
    `严格禁止：\n` +
    `- 不要替他改写或补写任何内容。他必须自己写，否则面试时答不上第二层。\n` +
    `- 不要评价这个人，只针对文字。\n` +
    `- 不要问草稿里已经答清楚的问题。\n\n` +
    `readiness 判定：\n` +
    `- thin：只说了做过什么，没有判断依据也没有可验证结果\n` +
    `- ok：有具体动作和结果，但取舍理由或量化还不够\n` +
    `- solid：具体动作、取舍依据、可量化结果都有，能撑住两三轮追问\n\n` +
    `只输出 JSON。`;

  const result = await structured(
    [
      { role: "system", content: system },
      { role: "user", content: `草稿：\n${draft}` },
    ],
    ProbeSchema,
    {
      temperature: 0.6,
      mockIntent: "evidence_probe",
      fallback: fallbackQuestions(kind, draft),
    }
  );

  const labels = {
    thin: "还比较单薄",
    ok: "基本可用",
    solid: "能撑住追问",
  } as const;

  // 本地检测与模型结果合并，按 quote 去重（模型可能报同一个词）
  const merged = [...detectVagueSpots(draft)];
  for (const v of result.data.vagueSpots) {
    if (!merged.some((m) => m.quote === v.quote)) merged.push(v);
  }

  // 本地已经发现明显笼统词时，就绪度不能高于「基本可用」——
  // 模型有时会对满是「负责了」的草稿给出 solid
  let readiness = result.data.readiness;
  if (merged.length >= 3 && readiness === "solid") readiness = "ok";
  if (merged.length >= 5) readiness = "thin";

  return {
    questions: result.data.questions,
    vagueSpots: merged.slice(0, 6),
    readiness,
    readinessLabel: labels[readiness],
    notice:
      "这些问题不需要在这里回答，是给你自己检查用的——" +
      "把答案补进上面的字段里，这条证据才经得起面试追问。" +
      "系统刻意不代写：AI 编的内容你答不上第二层。",
    degraded: result.meta.degraded,
  };
}
