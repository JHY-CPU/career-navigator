/**
 * 结构化输出：让模型返回能直接渲染的 JSON
 *
 * 三重保障：
 *   1. response_format 要求模型输出 JSON 对象
 *   2. 容错解析（剥离 ```json 围栏、截取首个完整对象）
 *   3. Zod 校验失败时带着错误信息重试一次，仍失败则用兜底值
 * 目的是让「生成失败」不会变成前端白屏。
 */
import type { z } from "zod";
import { chat } from "./index";
import type { ChatMessage, ChatOptions, ChatResult } from "./types";

/** 从模型返回的文本里提取 JSON。处理围栏、前后废话等常见脏数据 */
export function extractJson(raw: string): unknown {
  const text = raw.trim();

  // 直接就是合法 JSON
  try {
    return JSON.parse(text);
  } catch {
    // 继续尝试
  }

  // ```json ... ``` 围栏
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // 继续
    }
  }

  // 截取首个平衡的 { } 或 [ ]（考虑字符串内的括号与转义）
  for (const [open, close] of [
    ["{", "}"],
    ["[", "]"],
  ] as const) {
    const start = text.indexOf(open);
    if (start === -1) continue;
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === '"') inStr = !inStr;
      if (inStr) continue;
      if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }

  throw new Error("模型返回中未找到可解析的 JSON");
}

export interface StructuredResult<T> {
  data: T;
  meta: {
    provider: string;
    model: string;
    latencyMs: number;
    degraded: boolean;
    /** 是否触发了修复重试 */
    repaired: boolean;
    /** 校验最终失败、用了兜底值 */
    usedFallback: boolean;
  };
}

export interface StructuredOptions<T> extends ChatOptions {
  /** 校验彻底失败时的兜底值。不给则抛错 */
  fallback?: T;
}

/**
 * 要求模型按 schema 输出，并保证返回值一定通过校验。
 */
export async function structured<T>(
  messages: ChatMessage[],
  schema: z.ZodType<T>,
  opts?: StructuredOptions<T>
): Promise<StructuredResult<T>> {
  const withJson: ChatOptions = { ...opts, json: true };

  const attempt = async (msgs: ChatMessage[]): Promise<[T, ChatResult]> => {
    const res = await chat(msgs, withJson);
    const parsed = schema.parse(extractJson(res.content));
    return [parsed, res];
  };

  try {
    const [data, res] = await attempt(messages);
    return {
      data,
      meta: {
        provider: res.provider,
        model: res.model,
        latencyMs: res.latencyMs,
        degraded: res.degraded,
        repaired: false,
        usedFallback: false,
      },
    };
  } catch (firstErr) {
    // 带着错误信息让模型自我修复一次
    const reason =
      firstErr instanceof Error ? firstErr.message.slice(0, 600) : "解析失败";
    const repairMsgs: ChatMessage[] = [
      ...messages,
      {
        role: "user",
        content:
          `你上一次的输出无法通过校验，错误信息：\n${reason}\n\n` +
          `请只输出修正后的 JSON 对象，不要任何解释文字、不要 Markdown 围栏。`,
      },
    ];

    try {
      const [data, res] = await attempt(repairMsgs);
      return {
        data,
        meta: {
          provider: res.provider,
          model: res.model,
          latencyMs: res.latencyMs,
          degraded: res.degraded,
          repaired: true,
          usedFallback: false,
        },
      };
    } catch (secondErr) {
      if (opts?.fallback === undefined) throw secondErr;
      return {
        data: opts.fallback,
        meta: {
          provider: "fallback",
          model: "none",
          latencyMs: 0,
          degraded: true,
          repaired: true,
          usedFallback: true,
        },
      };
    }
  }
}
