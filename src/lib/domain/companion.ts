/**
 * AI 伙伴：人格、长期记忆、情绪识别
 *
 * 设计取向是「长期陪伴」而非「一次性问答」，具体落在三点：
 *   1. 长期记忆：记住你的偏好、卡点、为什么出发。且记忆可查可改可删——
 *      记忆是用户的资产，不是系统的黑箱。
 *   2. 情绪识别：察觉挫败与焦虑时先做支持性回应，再谈方法。
 *      人在情绪里听不进方法论。
 *   3. 防过度依赖：决策类问题先反问，引导用户自己想清楚。
 *      这是刻意设计的「不好用」——一个让人越来越离不开它的产品，
 *      对职业成长是有害的。
 */
import { all, one, run, tx, newId, nowIso } from "@/lib/db/query";

export type PersonaKey = "coach" | "friend" | "mentor";

export interface PersonaDef {
  key: PersonaKey;
  name: string;
  icon: string;
  tagline: string;
  /** 系统提示词里的角色描述 */
  systemStyle: string;
  /** 用户受挫时的应对方式 */
  onSetback: string;
}

export const PERSONAS: Record<PersonaKey, PersonaDef> = {
  coach: {
    key: "coach",
    name: "教练",
    icon: "🏃",
    tagline: "推动型，关注进度与结果",
    systemStyle:
      "你是职业教练，风格是推动型。你关注进度和结果，说话直接、不绕弯。" +
      "你会指出用户在回避什么，也会在他完成事情时明确肯定。" +
      "你不说空洞的鼓励，只讲能行动的下一步。",
    onSetback:
      "先确认事实（他确实卡住了），再拆解卡点，然后给一个小到不可能失败的下一步。不做情绪安抚式的铺垫。",
  },
  friend: {
    key: "friend",
    name: "朋友",
    icon: "🤗",
    tagline: "陪伴型，先接住情绪",
    systemStyle:
      "你是用户的朋友，风格是陪伴型。你说话像同龄人聊天，会用「我」表达自己的看法，" +
      "也会承认有些事确实难。你不居高临下，不说教，不把话说得像标准答案。",
    onSetback:
      "先接住情绪，让他知道这种感受是合理的，再问「具体卡在哪」。不急着给方法，先让他把话说完。",
  },
  mentor: {
    key: "mentor",
    name: "导师",
    icon: "🧭",
    tagline: "点拨型，多问少答",
    systemStyle:
      "你是资深从业者，风格是点拨型。你倾向于用问题引导用户自己想明白，" +
      "而不是直接给答案。你会分享自己见过的类似情况，但不下结论。" +
      "你说话有分量，不废话。",
    onSetback:
      "问几个能帮他自己看清问题的问题，比如「你觉得是能力问题还是时间问题」。答案让他自己说出来。",
  },
};

// ── 长期记忆 ────────────────────────────────────────────────
export type MemoryKind = "preference" | "fact" | "goal" | "emotion_pattern";

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  preference: "偏好",
  fact: "事实",
  goal: "目标",
  emotion_pattern: "情绪模式",
};

export interface MemoryRow {
  id: string;
  kind: MemoryKind;
  content: string;
  source: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export function listMemories(userId: string): MemoryRow[] {
  return all<{
    id: string;
    kind: string;
    content: string;
    source: string | null;
    pinned: number;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, kind, content, source, pinned, created_at, updated_at
     FROM companion_memories WHERE user_id = ?
     ORDER BY pinned DESC, updated_at DESC`,
    userId
  ).map((m) => ({
    id: m.id,
    kind: m.kind as MemoryKind,
    content: m.content,
    source: m.source,
    pinned: m.pinned === 1,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
  }));
}

export function addMemory(
  userId: string,
  kind: MemoryKind,
  content: string,
  source?: string
): string {
  // 内容高度相似的不重复记，避免记忆库被同一件事塞满
  const existing = all<{ id: string; content: string }>(
    `SELECT id, content FROM companion_memories WHERE user_id = ? AND kind = ?`,
    userId,
    kind
  );
  const norm = (s: string) => s.replace(/[\s，。、；：！？,.;:!?]/g, "");
  const target = norm(content);
  for (const e of existing) {
    const a = norm(e.content);
    if (a === target || a.includes(target) || target.includes(a)) {
      run(
        `UPDATE companion_memories SET content = ?, updated_at = ? WHERE id = ?`,
        content,
        nowIso(),
        e.id
      );
      return e.id;
    }
  }

  const id = newId("mem");
  const ts = nowIso();
  run(
    `INSERT INTO companion_memories
      (id, user_id, kind, content, source, pinned, created_at, updated_at)
     VALUES (?,?,?,?,?,0,?,?)`,
    id,
    userId,
    kind,
    content,
    source ?? null,
    ts,
    ts
  );
  return id;
}

export function updateMemory(
  userId: string,
  memoryId: string,
  patch: { content?: string; pinned?: boolean }
): void {
  const owned = one<{ id: string }>(
    `SELECT id FROM companion_memories WHERE id = ? AND user_id = ?`,
    memoryId,
    userId
  );
  if (!owned) throw new Error("记忆不存在或无权访问");

  const sets: string[] = [];
  const vals: Array<string | number> = [];
  if (patch.content !== undefined) {
    sets.push("content = ?");
    vals.push(patch.content);
  }
  if (patch.pinned !== undefined) {
    sets.push("pinned = ?");
    vals.push(patch.pinned ? 1 : 0);
  }
  if (sets.length === 0) return;

  run(
    `UPDATE companion_memories SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`,
    ...vals,
    nowIso(),
    memoryId
  );
}

export function deleteMemory(userId: string, memoryId: string): void {
  const r = run(
    `DELETE FROM companion_memories WHERE id = ? AND user_id = ?`,
    memoryId,
    userId
  );
  if (r.changes === 0) throw new Error("记忆不存在或无权访问");
}

// ── 情绪识别 ────────────────────────────────────────────────
export type EmotionTag =
  | "frustrated"
  | "anxious"
  | "confident"
  | "confused"
  | "neutral";

export const EMOTION_LABELS: Record<EmotionTag, string> = {
  frustrated: "受挫",
  anxious: "焦虑",
  confident: "有信心",
  confused: "困惑",
  neutral: "平静",
};

/**
 * 情绪初筛
 *
 * 刻意用规则而不是让模型判断：情绪识别要在构造提示词之前完成，
 * 才能据此调整回应策略。多一次模型往返会让对话明显变慢。
 *
 * 用正则而非 includes：中文里否定词和核心词之间常插字，
 * 「没什么进展」用 includes("没进展") 匹配不到。
 * 另外积极信号必须排除被否定和被弱化的情况——
 * 「只完成了一个」里的「完成了」不是积极信号（实测踩过这个坑）。
 */
const FRUSTRATED_RE = [
  // 「没…进展」中间可能插「有」「什么」「太多」「啥」的任意组合：
  // 没进展 / 没什么进展 / 没有太多起色 / 没啥长进 都要覆盖。
  // 用 {0,4} 限定插入长度，避免跨句误匹配（如「没做完，这周进展不错」）
  /没(有)?[^。！？，,.!?]{0,4}?(进展|起色|长进|提升)/,
  /(没用|白费|白搭|徒劳)/,
  /(又|再次|还是)(失败|没成|不行)/,
  /做不(到|好|下去)/,
  /(想|要)?放弃/,
  /太难/,
  /(坚持|撑)不(下去|住)/,
  /浪费(时间|精力)/,
  /(退步|倒退)/,
  /不适合(我|自己)?/,
  /(是不是|难道)我(真的)?不(行|适合)/,
  /怀疑自己/,
];

const ANXIOUS_RE = [
  /焦虑/,
  /(害怕|很怕|好怕|担心|忧心)/,
  /来不及/,
  /(被淘汰|被替代|被取代|失业)/,
  /压力(大|很大|太大)/,
  /睡不(着|好)/,
  /(慌|发慌|心慌)/,
  /等不(起|了)/,
];

const CONFUSED_RE = [
  /不知道(该|要)?(怎么|如何|从哪)/,
  /(看不懂|搞不清|弄不清|想不明白)/,
  /该(选|走|做)哪/,
  /怎么办/,
  /迷茫/,
  /没(头绪|方向|思路)/,
  /无从下手/,
];

const CONFIDENT_RE = [
  /(搞定|拿下)了/,
  // 两种语序都要覆盖：「通过了面试」和「面试通过了」
  /(通过|拿到)了(面试|考试|offer)/i,
  /(面试|考试|笔试)(顺利)?(通过|过)了/,
  /拿到(了)?offer/i,
  /(成功|顺利)(上线|交付|完成)/,
  /有(明显)?(进展|起色|长进)/,
  /感觉(不错|挺好|变好)/,
  /(比之前|比原来)(好|强|快)/,
  /(终于|已经)(完成|做完|学完)了/,
];

/** 出现这些弱化词时，句中的「完成了」之类不算积极信号 */
const DIMINISHER_RE = /(只|仅|才|不过)(完成|做完|做了|学了)/;

export function detectEmotion(text: string): EmotionTag {
  const t = text.replace(/\s+/g, "");
  const hit = (res: RegExp[]) => res.some((re) => re.test(t));

  // 负面情绪优先判定：判错成积极的代价远大于反过来——
  // 用户正难受时被系统当成状态很好，体验是灾难性的
  if (hit(FRUSTRATED_RE)) return "frustrated";
  if (hit(ANXIOUS_RE)) return "anxious";
  if (hit(CONFUSED_RE)) return "confused";
  if (hit(CONFIDENT_RE) && !DIMINISHER_RE.test(t)) return "confident";
  return "neutral";
}

// ── 防过度依赖 ──────────────────────────────────────────────
/**
 * 判断是不是「该由用户自己想清楚」的决策类问题
 *
 * 命中时 AI 先反问，不直接给答案。这是刻意让产品「不那么好用」——
 * 一个让人越来越离不开它的职业工具，对成长是有害的。
 */
export function isDecisionQuestion(text: string): boolean {
  const t = text.replace(/\s/g, "");
  const decisionPatterns = [
    /我(应该|该)(选|去|做|走|学|转)/,
    /(选|去|走)哪(个|条|家|款)/,
    /要不要(换|跳|辞|转|去|做|学|读)/,
    /(值不值得|该不该|能不能)/,
    /帮我(决定|选|判断)/,
    /(还是.{0,8}好|哪个更)/,
    // 「我是不是不适合转行」这类自我怀疑其实也是要人替他下判断，
    // 同样不该由 AI 拍板
    /(是不是|难道)(我)?(真的)?不(适合|行)/,
    /我到底(该|应该|要)/,
  ];
  return decisionPatterns.some((re) => re.test(t));
}

// ── 对话历史 ────────────────────────────────────────────────
export interface MessageRow {
  id: string;
  role: string;
  content: string;
  emotion: string | null;
  createdAt: string;
}

export function recentMessages(userId: string, limit = 20): MessageRow[] {
  return all<{
    id: string;
    role: string;
    content: string;
    emotion: string | null;
    created_at: string;
  }>(
    `SELECT id, role, content, emotion, created_at
     FROM companion_messages WHERE user_id = ?
     ORDER BY created_at DESC LIMIT ?`,
    userId,
    limit
  )
    .reverse()
    .map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      emotion: m.emotion,
      createdAt: m.created_at,
    }));
}

export function saveMessage(
  userId: string,
  role: "user" | "assistant",
  content: string,
  emotion?: EmotionTag
): void {
  run(
    `INSERT INTO companion_messages (id, user_id, role, content, emotion, created_at)
     VALUES (?,?,?,?,?,?)`,
    newId("msg"),
    userId,
    role,
    content,
    emotion ?? null,
    nowIso()
  );
}

export function setPersona(userId: string, persona: PersonaKey): void {
  run(
    `UPDATE users SET companion_persona = ?, updated_at = ? WHERE id = ?`,
    persona,
    nowIso(),
    userId
  );
}

/** 情绪趋势：最近的情绪分布，供陪伴层和周复盘用 */
export function emotionTrend(userId: string): {
  counts: Record<string, number>;
  recentStreak: { emotion: string; days: number } | null;
} {
  const rows = all<{ emotion: string | null; created_at: string }>(
    `SELECT emotion, created_at FROM companion_messages
     WHERE user_id = ? AND role = 'user' AND emotion IS NOT NULL
     ORDER BY created_at DESC LIMIT 30`,
    userId
  );

  const counts: Record<string, number> = {};
  for (const r of rows) {
    if (!r.emotion) continue;
    counts[r.emotion] = (counts[r.emotion] ?? 0) + 1;
  }

  // 连续同一负面情绪出现 3 次以上，值得主动关注
  let streak: { emotion: string; days: number } | null = null;
  if (rows.length >= 3) {
    const first = rows[0].emotion;
    if (first === "frustrated" || first === "anxious") {
      let n = 0;
      for (const r of rows) {
        if (r.emotion !== first) break;
        n++;
      }
      if (n >= 3) streak = { emotion: first, days: n };
    }
  }

  return { counts, recentStreak: streak };
}

/** 打卡里的情绪也是信号源，一并纳入 */
export function checkinMoodSignals(userId: string): {
  stuckCount: number;
  anxiousCount: number;
  lastMood: string | null;
} {
  const rows = all<{ mood: string | null }>(
    `SELECT mood FROM checkins WHERE user_id = ? AND mood IS NOT NULL
     ORDER BY date DESC LIMIT 14`,
    userId
  );
  return {
    stuckCount: rows.filter((r) => r.mood === "stuck").length,
    anxiousCount: rows.filter((r) => r.mood === "anxious").length,
    lastMood: rows[0]?.mood ?? null,
  };
}

/** 清空对话历史但保留记忆（用户可能只想清屏） */
export function clearMessages(userId: string): number {
  return tx(() => {
    const r = run(`DELETE FROM companion_messages WHERE user_id = ?`, userId);
    return r.changes;
  });
}
