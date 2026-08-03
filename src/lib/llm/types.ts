/** 大模型适配层的公共类型 */

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatOptions {
  /** 覆盖默认模型 */
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** 强制模型输出 JSON 对象 */
  json?: boolean;
  /** 超时毫秒，默认 60s */
  timeoutMs?: number;
  signal?: AbortSignal;
  /**
   * 显式声明本次调用的意图，只被 Mock Provider 使用，真实模型忽略。
   *
   * 为什么需要：Mock 原来靠关键词嗅探判断该返回哪份兜底数据，
   * 但业务文本里的词会误命中——「AI 辅助办公」场景的背景里有
   * 「明天复盘会」，`复盘` 就把它判成了评分请求，导致对手角色
   * 返回一段评分文案。调用方自己最清楚意图，直接说明即可。
   */
  mockIntent?: string;
  /**
   * 供 Mock Provider 生成上下文相关兜底内容的额外信息，真实模型忽略。
   *
   * 目前用于场景训练：兜底对手需要知道是哪个场景、第几轮、是否最后一轮，
   * 才能只追问用户真正没说清的点。光看 messages 推不出这些。
   */
  mockContext?: {
    scenarioKey?: string;
    turnIndex?: number;
    isLast?: boolean;
  };
}

export interface ChatUsage {
  promptTokens?: number;
  completionTokens?: number;
}

export interface ChatResult {
  content: string;
  usage: ChatUsage;
  /** 实际服务本次请求的提供方，可能因降级而与配置不同 */
  provider: string;
  model: string;
  latencyMs: number;
  /** 是否是降级到 Mock 的结果 */
  degraded: boolean;
}

export interface LlmProvider {
  readonly name: string;
  readonly defaultModel: string;
  /** 是否具备真实调用能力（缺 Key 时为 false） */
  isConfigured(): boolean;
  chat(messages: ChatMessage[], opts?: ChatOptions): Promise<ChatResult>;
  /** 流式输出，逐段 yield 文本增量 */
  stream(
    messages: ChatMessage[],
    opts?: ChatOptions
  ): AsyncGenerator<string, ChatResult, void>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly provider?: string
  ) {
    super(message);
    this.name = "LlmError";
  }
}
