/**
 * 陪伴对话：上下文组装与记忆提炼
 *
 * 上下文里放什么是有取舍的：全塞进去会让提示词膨胀、响应变慢，
 * 而且模型会开始复述用户信息（显得很蠢）。这里只放三类：
 *   1. 长期记忆（置顶的全给，其余按更新时间取近的）
 *   2. 当前进度的关键数字（任务完成率、连续打卡、匹配度）
 *   3. 最近对话（限 12 轮）
 * 画像细节不塞——需要时模型会问，问了反而显得在乎。
 */
import { z } from "zod";
import { auditedStream, auditedChat } from "@/lib/llm/audited";
import { structured } from "@/lib/llm/structured";
import { one, all } from "@/lib/db/query";
import {
  PERSONAS,
  listMemories,
  recentMessages,
  detectEmotion,
  isDecisionQuestion,
  emotionTrend,
  checkinMoodSignals,
  addMemory,
  EMOTION_LABELS,
  type PersonaKey,
  type EmotionTag,
} from "./companion";
import { profileSummary } from "./profile";
import { checkinStats } from "./tasks";

export interface ChatContext {
  persona: PersonaKey;
  emotion: EmotionTag;
  isDecision: boolean;
  memoryCount: number;
  hasNegativeStreak: boolean;
}

function buildProgressBrief(userId: string): string {
  const summary = profileSummary(userId);
  const checkins = checkinStats(userId);

  const tasks = all<{ status: string; c: number }>(
    `SELECT status, COUNT(*) AS c FROM tasks WHERE user_id = ? GROUP BY status`,
    userId
  );
  const byStatus = Object.fromEntries(tasks.map((t) => [t.status, t.c]));
  const done = byStatus.done ?? 0;
  const total = tasks.reduce((s, t) => s + t.c, 0);

  const path = one<{ title: string }>(
    `SELECT title FROM career_paths WHERE user_id = ? AND is_active = 1`,
    userId
  );

  const parts = [
    summary.targetRoleName ? `目标岗位：${summary.targetRoleName}` : null,
    summary.match ? `岗位匹配度 ${summary.match.score}%` : null,
    path ? `当前路径：${path.title}` : null,
    total > 0 ? `任务完成 ${done}/${total}` : "还没有任务",
    checkins.streak > 0 ? `连续打卡 ${checkins.streak} 天` : "最近没打卡",
    summary.topGaps.length > 0
      ? `最大技能缺口：${summary.topGaps
          .slice(0, 3)
          .map((g) => `${g.skillName}(${g.current}/${g.bar})`)
          .join("、")}`
      : null,
  ].filter(Boolean);

  return parts.join("；");
}

export function buildSystemPrompt(userId: string): {
  system: string;
  context: ChatContext;
} {
  const user = one<{ display_name: string; companion_persona: string }>(
    `SELECT display_name, companion_persona FROM users WHERE id = ?`,
    userId
  );
  const persona = (user?.companion_persona ?? "coach") as PersonaKey;
  const def = PERSONAS[persona] ?? PERSONAS.coach;

  const memories = listMemories(userId);
  const pinned = memories.filter((m) => m.pinned);
  const others = memories.filter((m) => !m.pinned).slice(0, 12);
  const useMemories = [...pinned, ...others];

  const trend = emotionTrend(userId);
  const moods = checkinMoodSignals(userId);
  const hasNegativeStreak =
    trend.recentStreak !== null || moods.stuckCount >= 3 || moods.anxiousCount >= 3;

  const lines: string[] = [
    def.systemStyle,
    "",
    `你在陪伴一位正在做职业转型/成长的用户，他叫${user?.display_name ?? "用户"}。`,
    "",
    `他当前的情况：${buildProgressBrief(userId)}`,
  ];

  if (useMemories.length > 0) {
    lines.push(
      "",
      "你记得关于他的这些事（这是你们长期相处积累的，自然地用，不要复述给他听）：",
      ...useMemories.map((m) => `- [${m.kind}] ${m.content}`)
    );
  }

  if (hasNegativeStreak) {
    lines.push(
      "",
      "注意：他最近连续表现出负面情绪（受挫或焦虑）。" +
        `处理方式：${def.onSetback}` +
        "不要在这种时候堆方法论或加任务。"
    );
  }

  lines.push(
    "",
    "硬性要求：",
    "1. 回复控制在 120 字以内，除非用户明确要求详细展开。说话要像人，不要分点罗列。",
    "2. 不要复述他的画像数据给他听（他自己看得到），只在需要时引用一个具体数字。",
    "3. 不要说「作为 AI」这类话，也不要反复表达共情——说一次就够。",
    "4. 不要给医疗、法律、投资类的专业建议，这不在你的职责范围。",
    "5. 涉及职业选择的建议，末尾不需要加免责声明（界面上已有），但也不要把自己的判断说成唯一答案。"
  );

  return {
    system: lines.join("\n"),
    context: {
      persona,
      emotion: "neutral",
      isDecision: false,
      memoryCount: useMemories.length,
      hasNegativeStreak,
    },
  };
}

/** 流式对话 */
export async function* streamReply(
  userId: string,
  userMessage: string
): AsyncGenerator<string, { emotion: EmotionTag; degraded: boolean }, void> {
  const { system, context } = buildSystemPrompt(userId);
  const emotion = detectEmotion(userMessage);
  const isDecision = isDecisionQuestion(userMessage);

  const extra: string[] = [];

  if (emotion === "frustrated" || emotion === "anxious") {
    extra.push(
      `用户这条消息里有明显的${EMOTION_LABELS[emotion]}情绪。` +
        `先接住情绪再谈方法——人在情绪里听不进方法论。` +
        `具体做法：${PERSONAS[context.persona].onSetback}`
    );
  }

  if (isDecision) {
    // 防过度依赖：决策类问题先反问
    extra.push(
      "用户在问一个需要他自己做决定的问题（选择、要不要、值不值得）。" +
        "不要直接替他做决定。先问一到两个能帮他把决策条件想清楚的问题，" +
        "比如他真正在意什么、最坏情况他能不能接受。" +
        "如果他之后仍要你的看法，可以给，但要说清这是基于什么前提的判断。" +
        "这样做的原因：职业决策的后果由他承担，代替他决定对他没有好处。"
    );
  }

  const history = recentMessages(userId, 12);

  const messages = [
    { role: "system" as const, content: [system, ...extra].join("\n\n") },
    ...history.map((m) => ({
      role: (m.role === "user" ? "user" : "assistant") as "user" | "assistant",
      content: m.content,
    })),
    { role: "user" as const, content: userMessage },
  ];

  const iter = auditedStream(
    messages,
    {
      userId,
      action: "companion_chat",
      dataKinds: ["对话内容", "进度摘要", "长期记忆"],
    },
    { temperature: 0.85, maxTokens: 600, mockIntent: "companion_chat" }
  );

  let degraded = false;
  while (true) {
    const { value, done } = await iter.next();
    if (done) {
      degraded = value.degraded;
      break;
    }
    yield value;
  }

  return { emotion, degraded };
}

// ── 记忆提炼 ────────────────────────────────────────────────
const MemoryExtractSchema = z.object({
  memories: z
    .array(
      z.object({
        kind: z.enum(["preference", "fact", "goal", "emotion_pattern"]),
        content: z.string().min(4).max(200),
      })
    )
    .max(3)
    .default([]),
});

/**
 * 从一轮对话里提炼值得长期记住的信息
 *
 * 刻意限制每轮最多 3 条，且要求「跨会话仍然有用」——
 * 否则记忆库很快会被「今天有点累」这类一次性内容塞满，
 * 反而挤掉真正重要的信息。
 */
export async function extractMemories(
  userId: string,
  userMessage: string,
  assistantReply: string
): Promise<Array<{ kind: string; content: string }>> {
  const existing = listMemories(userId)
    .slice(0, 20)
    .map((m) => m.content);

  const system =
    `从一轮对话里提炼值得长期记住的用户信息。\n\n` +
    `只提炼满足以下全部条件的内容：\n` +
    `1. 跨会话仍然有用（下次对话时知道这件事会更好地帮他）\n` +
    `2. 关于用户本人的稳定特征、处境或目标，不是一次性的状态\n` +
    `3. 不是系统已经掌握的画像数据（技能分、目标岗位、任务进度都不用记）\n\n` +
    `kind 含义：\n` +
    `- preference：偏好与工作/学习方式，如「倾向先做后学」「不喜欢看视频教程」\n` +
    `- fact：稳定的客观处境，如「孩子还小，晚上时间碎片化」\n` +
    `- goal：他自己表述的目标或动机，如「想证明转行不需要重新读书」\n` +
    `- emotion_pattern：反复出现的情绪反应模式，如「任务受阻时倾向自责」\n\n` +
    `不要提炼：今天的状态、单次的事件、寒暄、系统已有的数据。\n` +
    `已经记住的内容（不要重复提炼）：\n${
      existing.length > 0 ? existing.map((c) => `- ${c}`).join("\n") : "（暂无）"
    }\n\n` +
    `没有值得记的就返回空数组。只输出 JSON。`;

  const result = await structured(
    [
      { role: "system", content: system },
      {
        role: "user",
        content: `用户说：${userMessage}\n\n你回复：${assistantReply}`,
      },
    ],
    MemoryExtractSchema,
    {
      temperature: 0.3,
      maxTokens: 400,
      // 降级模式下不硬造记忆——记错的记忆会污染后续所有建议，
      // 宁可不记。真实模型下才做提炼。
      mockIntent: "memory_extract",
      fallback: { memories: [] },
    }
  );

  const saved: Array<{ kind: string; content: string }> = [];
  for (const m of result.data.memories) {
    addMemory(userId, m.kind, m.content, "从对话中提炼");
    saved.push(m);
  }
  return saved;
}

/** 主动回访：由系统发起的一句话，不需要用户先说 */
export async function proactiveCheckIn(userId: string): Promise<{
  message: string;
  reason: string;
  degraded: boolean;
} | null> {
  const checkins = checkinStats(userId);
  const moods = checkinMoodSignals(userId);
  const trend = emotionTrend(userId);

  const lastMsg = one<{ created_at: string }>(
    `SELECT created_at FROM companion_messages WHERE user_id = ?
     ORDER BY created_at DESC LIMIT 1`,
    userId
  );

  const overdue = one<{ c: number }>(
    `SELECT COUNT(*) AS c FROM tasks WHERE user_id = ? AND status = 'overdue'`,
    userId
  )?.c ?? 0;

  // 判断是否值得主动说话，以及为什么
  let reason: string | null = null;
  if (trend.recentStreak) {
    reason = `连续 ${trend.recentStreak.days} 次表现出${
      EMOTION_LABELS[trend.recentStreak.emotion as EmotionTag]
    }情绪`;
  } else if (moods.stuckCount >= 3) {
    reason = `最近 14 天有 ${moods.stuckCount} 次打卡标记为「卡住了」`;
  } else if (overdue >= 3) {
    reason = `有 ${overdue} 个任务逾期`;
  } else if (checkins.streak === 0 && checkins.total > 3) {
    reason = "打卡连续记录中断了";
  } else if (checkins.streak >= 14) {
    reason = `连续打卡已达 ${checkins.streak} 天`;
  }

  if (!reason) return null;

  // 距上次对话不到 12 小时就不打扰
  if (lastMsg) {
    const hours = (Date.now() - new Date(lastMsg.created_at).getTime()) / 3600_000;
    if (hours < 12) return null;
  }

  const { system } = buildSystemPrompt(userId);
  const res = await auditedChat(
    [
      { role: "system", content: system },
      {
        role: "user",
        content:
          `[系统触发的主动回访，用户还没说话]\n触发原因：${reason}\n\n` +
          `请主动说一句话开启对话。要求：\n` +
          `1. 不要说「我注意到系统显示」这类暴露机制的话，像朋友想起来问一句。\n` +
          `2. 不要一上来就给方案或加任务。\n` +
          `3. 60 字以内，最后落在一个具体的问题上。`,
      },
    ],
    {
      userId,
      action: "companion_proactive",
      dataKinds: ["进度摘要", "情绪信号"],
    },
    { temperature: 0.9, maxTokens: 200, mockIntent: "companion_chat" }
  );

  return { message: res.content.trim(), reason, degraded: res.degraded };
}
