/**
 * 提供方注册与降级策略
 *
 * 优先用配置好的真实模型；调用失败（网络、配额、超时）自动降级到 Mock，
 * 保证任何时候接口都有可用返回。降级会在返回结果里标记 degraded=true，
 * 前端据此显示提示，不伪装成真实输出。
 */
import type { ChatMessage, ChatOptions, ChatResult, LlmProvider } from "./types";
import { OpenAICompatibleProvider } from "./openai-compatible";
import { MockProvider } from "./mock";

export type ProviderKey = "deepseek" | "qwen" | "bailing" | "mock";

const PRESETS: Record<
  Exclude<ProviderKey, "mock">,
  { baseUrl: string; defaultModel: string; keyEnv: string }
> = {
  deepseek: {
    baseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-chat",
    keyEnv: "DEEPSEEK_API_KEY",
  },
  qwen: {
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    keyEnv: "DASHSCOPE_API_KEY",
  },
  bailing: {
    // 百灵大模型：等拿到企业版接入信息后填 BAILING_BASE_URL 即可
    baseUrl: "",
    defaultModel: "bailing-pro",
    keyEnv: "BAILING_API_KEY",
  },
};

export const mockProvider = new MockProvider();

function buildProvider(key: Exclude<ProviderKey, "mock">): LlmProvider {
  const preset = PRESETS[key];
  const envPrefix = key.toUpperCase();
  return new OpenAICompatibleProvider({
    name: key,
    baseUrl: process.env[`${envPrefix}_BASE_URL`] ?? preset.baseUrl,
    apiKey: process.env[preset.keyEnv] ?? "",
    defaultModel: process.env[`${envPrefix}_MODEL`] ?? preset.defaultModel,
  });
}

/** 读环境变量决定主用提供方，默认 deepseek */
export function primaryProvider(): LlmProvider {
  const key = (process.env.LLM_PROVIDER ?? "deepseek") as ProviderKey;
  if (key === "mock") return mockProvider;
  const p = buildProvider(key);
  return p.isConfigured() ? p : mockProvider;
}

export interface LlmStatus {
  provider: string;
  model: string;
  configured: boolean;
  degradedReason?: string;
}

export function llmStatus(): LlmStatus {
  const key = (process.env.LLM_PROVIDER ?? "deepseek") as ProviderKey;
  if (key === "mock") {
    return {
      provider: "mock",
      model: mockProvider.defaultModel,
      configured: true,
      degradedReason: "已显式配置为降级模式",
    };
  }
  const p = buildProvider(key);
  if (!p.isConfigured()) {
    return {
      provider: "mock",
      model: mockProvider.defaultModel,
      configured: false,
      degradedReason: `缺少 ${PRESETS[key as Exclude<ProviderKey, "mock">].keyEnv}，已降级到本地兜底模型`,
    };
  }
  return { provider: p.name, model: p.defaultModel, configured: true };
}

/** 非流式调用，失败自动降级 */
export async function chat(
  messages: ChatMessage[],
  opts?: ChatOptions
): Promise<ChatResult> {
  const p = primaryProvider();
  if (p === mockProvider) return mockProvider.chat(messages, opts);
  try {
    return await p.chat(messages, opts);
  } catch (err) {
    const result = await mockProvider.chat(messages, opts);
    return {
      ...result,
      degraded: true,
      provider: `mock(降级自 ${p.name})`,
      // 把原始失败原因带出去，便于排查与审计
      content: result.content,
      latencyMs: result.latencyMs,
      usage: result.usage,
      model: `${result.model} · 原因: ${
        err instanceof Error ? err.message.slice(0, 120) : "未知错误"
      }`,
    };
  }
}

/** 流式调用。真实模型首个 chunk 前失败则降级；已开始输出后失败不再切换 */
export async function* streamChat(
  messages: ChatMessage[],
  opts?: ChatOptions
): AsyncGenerator<string, ChatResult, void> {
  const p = primaryProvider();
  if (p === mockProvider) return yield* mockProvider.stream(messages, opts);

  const iter = p.stream(messages, opts);
  let started = false;
  try {
    while (true) {
      const { value, done } = await iter.next();
      if (done) return value;
      started = true;
      yield value;
    }
  } catch (err) {
    if (started) throw err;
    const fallback = yield* mockProvider.stream(messages, opts);
    return {
      ...fallback,
      provider: `mock(降级自 ${p.name})`,
      model: `${fallback.model} · 原因: ${
        err instanceof Error ? err.message.slice(0, 120) : "未知错误"
      }`,
    };
  }
}

export type { ChatMessage, ChatOptions, ChatResult } from "./types";
