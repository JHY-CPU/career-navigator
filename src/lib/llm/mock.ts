/**
 * Mock 提供方：无 Key / 断网 / 配额耗尽时的降级兜底
 *
 * 设计目标：现场演示永远能跑完整流程。所以它不是返回占位符，
 * 而是按请求意图返回结构合理、内容可信的中文结果。
 * 前端会明确标注「降级模式」，不伪装成真实模型输出。
 */
import type {
  ChatMessage,
  ChatOptions,
  ChatResult,
  LlmProvider,
} from "./types";
import { MOCK_FIXTURES, type MockIntent } from "./mock-fixtures";
import { buildOpponentReply } from "./mock-scenario";

/**
 * 判断该返回哪份兜底数据
 *
 * 优先用调用方显式声明的 mockIntent。关键词嗅探只作为兜底——
 * 业务文本里的词会误命中，比如场景背景里的「复盘会」会被判成评分请求。
 */
/**
 * 取兜底内容
 *
 * 场景对手单独走 buildOpponentReply：它需要读用户这轮实际说了什么，
 * 只追问真正缺失的点。固定文案会出现「用户已给出绝对时间、对手还在
 * 问时区」这种自相矛盾，演示时很扎眼。
 */
function resolveContent(
  messages: ChatMessage[],
  opts: ChatOptions | undefined,
  intent: MockIntent
): string {
  if (intent === "scenario_turn" && opts?.mockContext?.scenarioKey) {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) {
      return buildOpponentReply(
        opts.mockContext.scenarioKey,
        lastUser.content,
        opts.mockContext.turnIndex ?? 0,
        opts.mockContext.isLast ?? false
      );
    }
  }
  return MOCK_FIXTURES[intent](opts?.json ?? false);
}

export function detectIntent(
  messages: ChatMessage[],
  explicit?: string
): MockIntent {
  if (explicit && explicit in MOCK_FIXTURES) return explicit as MockIntent;

  const text = messages
    .map((m) => m.content)
    .join("\n")
    .toLowerCase();

  const has = (...keys: string[]) => keys.some((k) => text.includes(k));

  if (has("简历", "resume", "抽取")) return "resume_parse";
  if (has("雷达", "能力画像", "画像分析", "维度评分")) return "profile_radar";
  if (has("职业路径", "发展路径", "阶段规划", "3-5 年", "3-5年")) return "career_path";
  if (has("学习单元", "任务拆解", "周计划")) return "task_breakdown";
  if (has("评分", "打分", "反馈报告", "复盘")) return "scenario_score";
  if (has("远程协作", "异步", "跨岗位", "面试官", "场景")) return "scenario_turn";
  if (has("趋势", "岗位需求", "市场分析")) return "trend_analysis";
  return "companion_chat";
}

export class MockProvider implements LlmProvider {
  readonly name = "mock";
  readonly defaultModel = "mock-career-v1";

  isConfigured(): boolean {
    return true; // 永远可用，这是它存在的意义
  }

  async chat(
    messages: ChatMessage[],
    opts?: ChatOptions
  ): Promise<ChatResult> {
    const t0 = Date.now();
    const intent = detectIntent(messages, opts?.mockIntent);
    const content = resolveContent(messages, opts, intent);
    // 模拟一点延迟，让前端 loading 状态在演示中可见
    await new Promise((r) => setTimeout(r, 260));

    return {
      content,
      usage: { promptTokens: 0, completionTokens: 0 },
      provider: this.name,
      model: this.defaultModel,
      latencyMs: Date.now() - t0,
      degraded: true,
    };
  }

  async *stream(
    messages: ChatMessage[],
    opts?: ChatOptions
  ): AsyncGenerator<string, ChatResult, void> {
    const t0 = Date.now();
    const intent = detectIntent(messages, opts?.mockIntent);
    const content = resolveContent(messages, opts, intent);

    // 按中文语义边界切块，打字机效果更自然
    const chunks = content.match(/[^，。！？；\n]{1,14}[，。！？；\n]?/g) ?? [
      content,
    ];
    for (const chunk of chunks) {
      if (opts?.signal?.aborted) break;
      await new Promise((r) => setTimeout(r, 45));
      yield chunk;
    }

    return {
      content,
      usage: { promptTokens: 0, completionTokens: 0 },
      provider: this.name,
      model: this.defaultModel,
      latencyMs: Date.now() - t0,
      degraded: true,
    };
  }
}
