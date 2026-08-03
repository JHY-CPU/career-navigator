/**
 * 蚂蚁百宝箱企业版适配层
 *
 * 架构取向：平台智能体当大脑，本系统当身体。
 *   - 配了 TBOX_* 环境变量：对话走平台智能体，平台侧通过 MCP 反过来
 *     调本系统的工具读画像、写任务
 *   - 没配：直连 DeepSeek，功能完全一致，只是少了平台编排能力
 *
 * 平台的接口形态各家不同且可能调整，所以这里定义一个通用契约并做
 * 宽松的响应解析——拿到真实文档后只需改 parseReply 一处。
 * 不硬编码某个具体版本的字段名，是为了让你拿到账号后能快速联调。
 */
import type { ChatMessage, ChatOptions, ChatResult } from "@/lib/llm/types";

export interface TboxConfig {
  endpoint: string;
  apiKey: string;
  agentId: string;
  /** 平台侧智能体的展示名，仅用于审计日志 */
  agentName: string;
}

export function readTboxConfig(): TboxConfig | null {
  // 变量名与 .env.example 保持一致。曾经这里读的是 TBOX_ENDPOINT /
  // TBOX_API_KEY，而模板里写的是 TBOX_AGENT_ENDPOINT / TBOX_AGENT_KEY，
  // 名字对不上会导致「照模板填了却不生效」且没有任何报错。
  // 同时兼容旧名，避免已经按旧名配过的环境突然失效。
  const endpoint =
    process.env.TBOX_AGENT_ENDPOINT ?? process.env.TBOX_ENDPOINT;
  const apiKey = process.env.TBOX_AGENT_KEY ?? process.env.TBOX_API_KEY;
  const agentId = process.env.TBOX_AGENT_ID;
  if (!endpoint || !apiKey || !agentId) return null;
  return {
    endpoint,
    apiKey,
    agentId,
    agentName: process.env.TBOX_AGENT_NAME ?? "百宝箱智能体",
  };
}

export function isTboxConfigured(): boolean {
  return readTboxConfig() !== null;
}

/**
 * 宽松解析平台回复
 *
 * 不同平台/版本的字段名差异很大（choices[].message.content、data.answer、
 * output.text、result 等）。这里按常见形态依次尝试，都不匹配时把原始
 * 响应体截断返回，便于联调时看清平台到底给了什么。
 */
export function parseReply(body: unknown): string {
  if (typeof body === "string") return body;
  if (!body || typeof body !== "object") return "";

  const b = body as Record<string, unknown>;

  // OpenAI 兼容形态
  const choices = b.choices as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(choices) && choices.length > 0) {
    const msg = choices[0].message as Record<string, unknown> | undefined;
    if (msg && typeof msg.content === "string") return msg.content;
    if (typeof choices[0].text === "string") return choices[0].text as string;
  }

  // 常见的自定义形态
  for (const path of [
    ["data", "answer"],
    ["data", "content"],
    ["data", "output"],
    ["output", "text"],
    ["output", "content"],
    ["result", "content"],
    ["answer"],
    ["content"],
    ["reply"],
    ["text"],
  ]) {
    let cur: unknown = b;
    let matched = true;
    for (const key of path) {
      if (cur && typeof cur === "object" && key in (cur as object)) {
        cur = (cur as Record<string, unknown>)[key];
      } else {
        matched = false;
        break;
      }
    }
    if (matched && typeof cur === "string" && cur.trim()) return cur;
  }

  // 都不匹配：把原始响应带出来，联调时能立刻看到平台的真实结构
  return `[未能解析平台响应，原始内容] ${JSON.stringify(body).slice(0, 800)}`;
}

export interface TboxCallResult extends ChatResult {
  agentName: string;
}

/**
 * 调用平台智能体
 *
 * 请求体同时带 messages（OpenAI 兼容）和 query + history（常见自定义形态），
 * 让平台侧无论按哪种约定解析都能拿到内容。多传几个字段的成本远低于
 * 联调时反复试错。
 */
export async function callTboxAgent(
  messages: ChatMessage[],
  opts?: ChatOptions
): Promise<TboxCallResult> {
  const cfg = readTboxConfig();
  if (!cfg) throw new Error("未配置百宝箱环境变量");

  const t0 = Date.now();
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const systemPrompt = messages.find((m) => m.role === "system")?.content;

  const payload: Record<string, unknown> = {
    agentId: cfg.agentId,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    query: lastUser?.content ?? "",
    history: messages
      .filter((m) => m.role !== "system")
      .slice(0, -1)
      .map((m) => ({ role: m.role, content: m.content })),
    stream: false,
  };
  if (systemPrompt) payload.systemPrompt = systemPrompt;
  if (opts?.temperature !== undefined) payload.temperature = opts.temperature;
  if (opts?.maxTokens !== undefined) payload.maxTokens = opts.maxTokens;

  const res = await fetch(cfg.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: opts?.signal ?? AbortSignal.timeout(opts?.timeoutMs ?? 60_000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `百宝箱返回 ${res.status}${detail ? `：${detail.slice(0, 300)}` : ""}`
    );
  }

  const body = await res.json().catch(() => null);
  const content = parseReply(body);

  // 平台通常不回传 token 用量，取不到就记 0，不编造数字
  const usage = extractUsage(body);

  return {
    content,
    usage,
    provider: `tbox:${cfg.agentName}`,
    model: cfg.agentId,
    degraded: false,
    latencyMs: Date.now() - t0,
    agentName: cfg.agentName,
  };
}

/** 平台配置状态，给伦理面板与部署说明页展示 */
export function tboxStatus() {
  const cfg = readTboxConfig();
  return {
    configured: cfg !== null,
    agentName: cfg?.agentName ?? null,
    agentId: cfg ? maskId(cfg.agentId) : null,
    endpoint: cfg ? maskEndpoint(cfg.endpoint) : null,
    mcpEndpoint: "/api/mcp",
    note: cfg
      ? "对话请求会转发给平台智能体；平台侧可通过 MCP 端点反向调用本系统的工具读取画像、写入任务。"
      : "未配置平台环境变量，当前直连大模型。功能完全一致，只是不经过平台编排。",
  };
}

/** 尽力提取 token 用量，取不到记 0 而不是编数字 */
function extractUsage(body: unknown): { promptTokens: number; completionTokens: number; totalTokens: number } {
  const zero = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  if (!body || typeof body !== "object") return zero;

  const b = body as Record<string, unknown>;
  const u = (b.usage ?? (b.data as Record<string, unknown>)?.usage) as
    | Record<string, unknown>
    | undefined;
  if (!u) return zero;

  const num = (...keys: string[]): number => {
    for (const k of keys) {
      const v = u[k];
      if (typeof v === "number" && Number.isFinite(v)) return v;
    }
    return 0;
  };

  const prompt = num("prompt_tokens", "promptTokens", "input_tokens");
  const completion = num("completion_tokens", "completionTokens", "output_tokens");
  return {
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: num("total_tokens", "totalTokens") || prompt + completion,
  };
}

/** 凭证不能明文回显到前端 */
function maskId(id: string): string {
  if (id.length <= 8) return "****";
  return `${id.slice(0, 4)}****${id.slice(-4)}`;
}

function maskEndpoint(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return "（格式不正确）";
  }
}
