/**
 * OpenAI 兼容协议提供方
 *
 * DeepSeek、通义千问（DashScope 兼容模式）、百灵等都走这一套协议，
 * 所以一个实现覆盖全部，切换只改环境变量，不改代码。
 *
 * 不引入 openai SDK：这里只用到 /chat/completions 一个端点，
 * 直接用 fetch 更轻，也少一个依赖。
 */
import type {
  ChatMessage,
  ChatOptions,
  ChatResult,
  LlmProvider,
} from "./types";
import { LlmError } from "./types";

interface ProviderConfig {
  name: string;
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
}

interface ChoiceDelta {
  choices?: Array<{
    delta?: { content?: string };
    message?: { content?: string };
    finish_reason?: string | null;
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const DEFAULT_TIMEOUT = 60_000;

export class OpenAICompatibleProvider implements LlmProvider {
  constructor(private readonly cfg: ProviderConfig) {}

  get name() {
    return this.cfg.name;
  }

  get defaultModel() {
    return this.cfg.defaultModel;
  }

  isConfigured(): boolean {
    return Boolean(this.cfg.apiKey && this.cfg.baseUrl);
  }

  private buildBody(
    messages: ChatMessage[],
    opts: ChatOptions | undefined,
    stream: boolean
  ) {
    const body: Record<string, unknown> = {
      model: opts?.model ?? this.cfg.defaultModel,
      messages,
      stream,
      temperature: opts?.temperature ?? 0.7,
    };
    if (opts?.maxTokens) body.max_tokens = opts.maxTokens;
    if (opts?.json) body.response_format = { type: "json_object" };
    if (stream) body.stream_options = { include_usage: true };
    return body;
  }

  private async post(
    messages: ChatMessage[],
    opts: ChatOptions | undefined,
    stream: boolean
  ): Promise<Response> {
    if (!this.isConfigured()) {
      throw new LlmError("未配置 API Key", undefined, this.name);
    }

    // 组合外部 signal 与超时
    const ac = new AbortController();
    const timeout = setTimeout(
      () => ac.abort(new Error("请求超时")),
      opts?.timeoutMs ?? DEFAULT_TIMEOUT
    );
    if (opts?.signal) {
      if (opts.signal.aborted) ac.abort(opts.signal.reason);
      else opts.signal.addEventListener("abort", () => ac.abort(opts.signal!.reason));
    }

    try {
      const res = await fetch(`${this.cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.cfg.apiKey}`,
        },
        body: JSON.stringify(this.buildBody(messages, opts, stream)),
        signal: ac.signal,
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new LlmError(
          `${this.name} 返回 ${res.status}: ${detail.slice(0, 300)}`,
          res.status,
          this.name
        );
      }
      return res;
    } finally {
      clearTimeout(timeout);
    }
  }

  async chat(
    messages: ChatMessage[],
    opts?: ChatOptions
  ): Promise<ChatResult> {
    const t0 = Date.now();
    const res = await this.post(messages, opts, false);
    const json = (await res.json()) as ChoiceDelta;
    const content = json.choices?.[0]?.message?.content ?? "";

    return {
      content,
      usage: {
        promptTokens: json.usage?.prompt_tokens,
        completionTokens: json.usage?.completion_tokens,
      },
      provider: this.name,
      model: opts?.model ?? this.cfg.defaultModel,
      latencyMs: Date.now() - t0,
      degraded: false,
    };
  }

  async *stream(
    messages: ChatMessage[],
    opts?: ChatOptions
  ): AsyncGenerator<string, ChatResult, void> {
    const t0 = Date.now();
    const res = await this.post(messages, opts, true);
    if (!res.body) throw new LlmError("响应无 body", undefined, this.name);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";
    const usage: ChatResult["usage"] = {};

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE 按空行分帧
      const frames = buffer.split("\n");
      buffer = frames.pop() ?? "";

      for (const line of frames) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") continue;

        let parsed: ChoiceDelta;
        try {
          parsed = JSON.parse(payload) as ChoiceDelta;
        } catch {
          continue; // 半帧，忽略
        }

        if (parsed.usage) {
          usage.promptTokens = parsed.usage.prompt_tokens;
          usage.completionTokens = parsed.usage.completion_tokens;
        }
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          yield delta;
        }
      }
    }

    return {
      content: full,
      usage,
      provider: this.name,
      model: opts?.model ?? this.cfg.defaultModel,
      latencyMs: Date.now() - t0,
      degraded: false,
    };
  }
}
