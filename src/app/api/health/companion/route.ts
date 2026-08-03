/**
 * 情绪与决策识别自检：GET /api/health/companion
 *
 * 这两个判断决定了 AI 是先安抚还是先给方法、是直接回答还是先反问，
 * 判错的体验代价很大（用户正难受时被当成状态很好）。
 * 所以做成可跑的用例集，而不是靠人肉验证。
 */
import { NextResponse } from "next/server";
import { detectEmotion, isDecisionQuestion } from "@/lib/domain/companion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMOTION_CASES: Array<[string, string]> = [
  ["这周只完成了两个任务里的一个，感觉自己没什么进展，是不是不适合转行", "frustrated"],
  ["学了两个月还是做不好，想放弃了", "frustrated"],
  ["每次都失败，浪费时间", "frustrated"],
  ["感觉自己在退步", "frustrated"],
  ["怀疑自己到底行不行", "frustrated"],
  ["很怕自己被 AI 替代", "anxious"],
  ["最近压力太大，睡不着", "anxious"],
  ["再学下去也来不及了吧", "anxious"],
  ["不知道该从哪里开始", "confused"],
  ["这两条路我该选哪个", "confused"],
  ["完全看不懂这个文档", "confused"],
  ["终于把部署搞定了", "confident"],
  ["面试通过了", "confident"],
  ["这周有明显进展", "confident"],
  ["比之前快了不少", "confident"],
  // 弱化词场景：不能判成积极
  ["只完成了一个任务", "neutral"],
  ["才做完两个", "neutral"],
  ["今天学了一下 RAG", "neutral"],
  ["帮我看看这个方案", "neutral"],
];

const DECISION_CASES: Array<[string, boolean]> = [
  ["我该选前端还是后端", true],
  ["要不要辞职去读研", true],
  ["这个证值不值得考", true],
  ["帮我决定一下", true],
  ["我是不是不适合做技术", true],
  ["我到底该往哪个方向走", true],
  ["Python 和 Java 哪个更适合入门", true],
  // 非决策类：应直接回答，不该反问
  ["RAG 是什么意思", false],
  ["帮我看看这段代码", false],
  ["今天完成了两个任务", false],
  ["这周计划怎么排的", false],
];

export async function GET() {
  const emotionResults = EMOTION_CASES.map(([text, expected]) => {
    const actual = detectEmotion(text);
    return { text, expected, actual, pass: actual === expected };
  });

  const decisionResults = DECISION_CASES.map(([text, expected]) => {
    const actual = isDecisionQuestion(text);
    return { text, expected, actual, pass: actual === expected };
  });

  const emotionFailed = emotionResults.filter((r) => !r.pass);
  const decisionFailed = decisionResults.filter((r) => !r.pass);
  const ok = emotionFailed.length === 0 && decisionFailed.length === 0;

  return NextResponse.json(
    {
      ok,
      emotion: {
        total: emotionResults.length,
        passed: emotionResults.length - emotionFailed.length,
        failed: emotionFailed,
      },
      decision: {
        total: decisionResults.length,
        passed: decisionResults.length - decisionFailed.length,
        failed: decisionFailed,
      },
    },
    { status: ok ? 200 : 500 }
  );
}
