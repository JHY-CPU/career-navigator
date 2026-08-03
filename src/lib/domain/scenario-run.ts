/**
 * 场景模拟：对话推进与评分
 *
 * 评分结果会回写到 skill_assessments，形成 训练→画像 的闭环。
 * 回写用混合而非覆盖：一次场景表现不足以推翻长期积累的自评，
 * 但也应该有影响。权重 30% 是个折中——足以让雷达图看得出变化，
 * 又不至于一次失手就把画像打崩。
 */
import { z } from "zod";
import { auditedChat } from "@/lib/llm/audited";
import { structured } from "@/lib/llm/structured";
import { all, one, run, tx, newId, nowIso, parseJson } from "@/lib/db/query";
import { getScenario, type ScenarioDef } from "./scenarios";
import { currentRadar } from "./profile";
import { normalizeRadar, type DimensionKey, type Radar } from "./dimensions";

/** 场景表现回写画像的权重 */
const SCENARIO_WEIGHT = 0.3;

export interface TranscriptTurn {
  role: "counterpart" | "user";
  content: string;
  at: string;
}

export interface RunState {
  id: string;
  scenarioKey: string;
  status: string;
  transcript: TranscriptTurn[];
  turnCount: number;
  maxTurns: number;
  scores: Record<string, number> | null;
  feedback: FeedbackReport | null;
}

export interface FeedbackReport {
  summary: string;
  perTurn: Array<{
    turn: number;
    quote: string;
    issue: string;
    rewrite: string;
  }>;
  strengths: string[];
  nextSuggestion: string;
  /** 回写到雷达图的维度变化 */
  radarDelta: Record<string, number>;
}

function loadRun(userId: string, runId: string) {
  const row = one<{
    id: string;
    scenario_key: string;
    status: string;
    transcript: string;
    turn_count: number;
    scores: string | null;
    feedback: string | null;
  }>(
    `SELECT id, scenario_key, status, transcript, turn_count, scores, feedback
     FROM scenario_runs WHERE id = ? AND user_id = ?`,
    runId,
    userId
  );
  if (!row) throw new Error("训练记录不存在或无权访问");
  return row;
}

function toState(
  row: ReturnType<typeof loadRun>,
  scenario: ScenarioDef
): RunState {
  return {
    id: row.id,
    scenarioKey: row.scenario_key,
    status: row.status,
    transcript: parseJson<TranscriptTurn[]>(row.transcript, []),
    turnCount: row.turn_count,
    maxTurns: scenario.maxTurns,
    scores: parseJson<Record<string, number> | null>(row.scores, null),
    feedback: parseJson<FeedbackReport | null>(row.feedback, null),
  };
}

/** 开一局新的训练 */
export function startRun(userId: string, scenarioKey: string): RunState {
  const scenario = getScenario(scenarioKey);
  if (!scenario) throw new Error("场景不存在");

  return tx(() => {
    // 同一场景已有进行中的局，直接返回，避免产生一堆半截记录
    const active = one<{ id: string }>(
      `SELECT id FROM scenario_runs
       WHERE user_id = ? AND scenario_key = ? AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      userId,
      scenarioKey
    );
    if (active) return toState(loadRun(userId, active.id), scenario);

    const ts = nowIso();
    const id = newId("run");
    const transcript: TranscriptTurn[] = [
      { role: "counterpart", content: scenario.opening, at: ts },
    ];
    run(
      `INSERT INTO scenario_runs
        (id, user_id, scenario_key, status, transcript, turn_count,
         created_at, updated_at)
       VALUES (?,?,?,'active',?,0,?,?)`,
      id,
      userId,
      scenarioKey,
      JSON.stringify(transcript),
      ts,
      ts
    );

    return {
      id,
      scenarioKey,
      status: "active",
      transcript,
      turnCount: 0,
      maxTurns: scenario.maxTurns,
      scores: null,
      feedback: null,
    };
  });
}

/** 放弃当前局，允许重开 */
export function abandonRun(userId: string, runId: string): void {
  loadRun(userId, runId);
  run(
    `UPDATE scenario_runs SET status = 'abandoned', updated_at = ?
     WHERE id = ? AND user_id = ?`,
    nowIso(),
    runId,
    userId
  );
}

/** 用户说一句，对手回一句 */
export async function submitTurn(
  userId: string,
  runId: string,
  message: string
): Promise<{ state: RunState; shouldScore: boolean; degraded: boolean }> {
  const row = loadRun(userId, runId);
  if (row.status !== "active") throw new Error("这一局已结束");

  const scenario = getScenario(row.scenario_key);
  if (!scenario) throw new Error("场景不存在");

  const transcript = parseJson<TranscriptTurn[]>(row.transcript, []);
  const ts = nowIso();
  transcript.push({ role: "user", content: message, at: ts });
  const turnCount = row.turn_count + 1;
  const isLast = turnCount >= scenario.maxTurns;

  // 对手角色发言
  const system =
    `你在一个职场沟通训练里扮演角色，与用户对话。\n\n` +
    `你的角色：${scenario.counterpartRole}\n` +
    `角色设定：${scenario.counterpartPersona}\n\n` +
    `场景背景：${scenario.briefing}\n\n` +
    `硬性要求：\n` +
    `1. 始终以这个角色的身份说话，不要跳出角色、不要评价用户表现、不要给建议。\n` +
    `2. 不要提及你是 AI 或这是训练。\n` +
    `3. 回复控制在 2-4 句，像真人在工作场景里说话。\n` +
    (isLast
      ? `4. 这是对话的最后一轮，请给出一个自然的收尾回应（表示接受、部分接受或仍有保留），不要提出新问题。\n`
      : `4. 如果用户的信息有歧义或缺失，按角色设定追问，不要替他补全。\n`);

  const messages = [
    { role: "system" as const, content: system },
    ...transcript.map((t) => ({
      role: (t.role === "user" ? "user" : "assistant") as "user" | "assistant",
      content: t.content,
    })),
  ];

  const reply = await auditedChat(
    messages,
    {
      userId,
      action: "scenario_turn",
      dataKinds: ["场景对话内容"],
    },
    {
      temperature: 0.8,
      maxTokens: 400,
      mockIntent: "scenario_turn",
      // 降级模式下兜底对手要读用户这轮实际说了什么，
      // 才能只追问真正缺失的点，不会问用户已经交代过的事
      mockContext: {
        scenarioKey: row.scenario_key,
        turnIndex: row.turn_count,
        isLast,
      },
    }
  );

  transcript.push({
    role: "counterpart",
    content: reply.content.trim(),
    at: nowIso(),
  });

  run(
    `UPDATE scenario_runs SET transcript = ?, turn_count = ?, updated_at = ?
     WHERE id = ?`,
    JSON.stringify(transcript),
    turnCount,
    nowIso(),
    runId
  );

  return {
    state: {
      id: runId,
      scenarioKey: row.scenario_key,
      status: "active",
      transcript,
      turnCount,
      maxTurns: scenario.maxTurns,
      scores: null,
      feedback: null,
    },
    shouldScore: isLast,
    degraded: reply.degraded,
  };
}

// ── 评分 ────────────────────────────────────────────────────
const ScoreSchema = z.object({
  scores: z.record(z.string(), z.number().min(0).max(100)),
  summary: z.string().min(20).max(600),
  strengths: z.array(z.string().max(200)).max(4).default([]),
  perTurn: z
    .array(
      z.object({
        turn: z.number().int().min(1),
        quote: z.string().max(300),
        issue: z.string().max(300),
        rewrite: z.string().max(500),
      })
    )
    .max(6)
    .default([]),
  nextSuggestion: z.string().max(400),
});

export async function scoreRun(
  userId: string,
  runId: string
): Promise<{ scores: Record<string, number>; feedback: FeedbackReport; radar: Radar; degraded: boolean }> {
  const row = loadRun(userId, runId);
  const scenario = getScenario(row.scenario_key);
  if (!scenario) throw new Error("场景不存在");

  /**
   * 已评分过就直接返回存下来的结果，不重新评也不再回写雷达图
   *
   * 评分会按 30% 权重把成绩混进画像。没有这个闸门时，重复调用会反复
   * 叠加——实测同一局评两次，不可替代性从 50 涨到 53 再涨到 55，
   * 继续调下去会一路逼近场景得分。前端双击「评分」或网络重试都会触发。
   */
  if (row.status === "scored") {
    const storedScores = parseJson<Record<string, number>>(row.scores, {});
    const storedFeedback = parseJson<FeedbackReport | null>(row.feedback, null);
    if (storedFeedback && Object.keys(storedScores).length > 0) {
      return {
        scores: storedScores,
        feedback: storedFeedback,
        radar: normalizeRadar(currentRadar(userId)),
        degraded: false,
      };
    }
    // 极端情况：状态是 scored 但结果缺失（比如中途崩过），
    // 那就往下重新评一次，总比返回空白报告好
  }

  const transcript = parseJson<TranscriptTurn[]>(row.transcript, []);
  const userTurns = transcript.filter((t) => t.role === "user");

  const dimList = scenario.dimensions
    .map((d) => `- ${d.key}（${d.label}）：${d.desc}`)
    .join("\n");

  const system =
    `你是职场沟通教练，要对一次场景训练做评分与反馈。\n\n` +
    `场景：${scenario.title}——${scenario.tagline}\n` +
    `用户的任务目标：${scenario.objective}\n\n` +
    `评分维度（scores 的键必须严格用这些，不要增减）：\n${dimList}\n\n` +
    `重点关注：\n${scenario.scoringFocus.map((f) => `- ${f}`).join("\n")}\n\n` +
    `硬性要求：\n` +
    `1. scores 的键必须恰好是：${scenario.dimensions.map((d) => d.key).join("、")}。\n` +
    `2. perTurn 里的 quote 必须是用户原话的片段，不能编造。\n` +
    `3. issue 要指出具体问题，不要写「可以更好」这类空话。\n` +
    `4. rewrite 要给出可直接用的改写版本，不是改写建议。\n` +
    `5. 只对用户的发言评分，不评价对手角色。\n` +
    `6. 用户做得好的地方写进 strengths，不要只挑错。\n` +
    `7. 打分参考：60 分是「达到基本要求」，80 分以上是「明显优秀」，` +
    `40 分以下是「有明确失误」。不要所有维度都给相近的分。\n` +
    `只输出 JSON。`;

  const convo = transcript
    .map((t, i) => `[${i + 1}] ${t.role === "user" ? "用户" : "对手"}：${t.content}`)
    .join("\n");

  const fallbackScores = Object.fromEntries(
    scenario.dimensions.map((d) => [d.key, 60])
  );

  const result = await structured(
    [
      { role: "system", content: system },
      { role: "user", content: `完整对话：\n${convo}` },
    ],
    ScoreSchema,
    {
      temperature: 0.4,
      mockIntent: "scenario_score",
      fallback: {
        scores: fallbackScores,
        summary:
          `完成了 ${userTurns.length} 轮对话。降级模式下无法生成详细反馈，` +
          `各维度按基准分 60 计。配置模型 Key 后可获得逐句反馈与改写建议。`,
        strengths: [],
        perTurn: [],
        nextSuggestion: "配置模型后重新训练一次，可获得针对你实际表述的反馈。",
      },
    }
  );

  // 模型可能给多或少键，按场景定义对齐
  const scores: Record<string, number> = {};
  for (const d of scenario.dimensions) {
    const v = result.data.scores[d.key];
    scores[d.key] = typeof v === "number" ? Math.round(v) : 60;
  }

  // ── 回写雷达图 ──────────────────────────────────────────
  const before = currentRadar(userId);
  const radarDelta: Record<string, number> = {};

  // 同一雷达维度可能对应多个场景维度，先按权重聚合
  const byDimension = new Map<DimensionKey, { sum: number; weight: number }>();
  for (const d of scenario.dimensions) {
    const bucket = byDimension.get(d.mapsTo) ?? { sum: 0, weight: 0 };
    bucket.sum += scores[d.key] * d.weight;
    bucket.weight += d.weight;
    byDimension.set(d.mapsTo, bucket);
  }

  const ts = nowIso();
  tx(() => {
    for (const [dim, b] of byDimension) {
      const scenarioScore = b.sum / b.weight;
      const old = before[dim];
      // 混合而非覆盖：一次表现不足以推翻长期积累，但应该有影响
      const blended = Math.round(
        old * (1 - SCENARIO_WEIGHT) + scenarioScore * SCENARIO_WEIGHT
      );
      if (blended === old) continue;
      radarDelta[dim] = blended - old;
      run(
        `INSERT INTO skill_assessments
          (id, user_id, dimension, score, source, evidence, created_at)
         VALUES (?,?,?,?,?,?,?)`,
        newId("as"),
        userId,
        dim,
        blended,
        "scenario",
        `「${scenario.title}」训练得分 ${Math.round(scenarioScore)}，` +
          `按 ${SCENARIO_WEIGHT * 100}% 权重与原有 ${old} 分混合`,
        ts
      );
    }

    const feedback: FeedbackReport = {
      summary: result.data.summary,
      perTurn: result.data.perTurn,
      strengths: result.data.strengths,
      nextSuggestion: result.data.nextSuggestion,
      radarDelta,
    };

    run(
      `UPDATE scenario_runs
       SET status = 'scored', scores = ?, feedback = ?, updated_at = ?
       WHERE id = ?`,
      JSON.stringify(scores),
      JSON.stringify(feedback),
      ts,
      runId
    );
  });

  return {
    scores,
    feedback: {
      summary: result.data.summary,
      perTurn: result.data.perTurn,
      strengths: result.data.strengths,
      nextSuggestion: result.data.nextSuggestion,
      radarDelta,
    },
    radar: normalizeRadar(currentRadar(userId)),
    degraded: result.meta.degraded,
  };
}

/** 历史记录 */
export function runHistory(userId: string) {
  return all<{
    id: string;
    scenario_key: string;
    status: string;
    turn_count: number;
    scores: string | null;
    created_at: string;
  }>(
    `SELECT id, scenario_key, status, turn_count, scores, created_at
     FROM scenario_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`,
    userId
  ).map((r) => {
    const scores = parseJson<Record<string, number>>(r.scores, {});
    const values = Object.values(scores);
    return {
      id: r.id,
      scenarioKey: r.scenario_key,
      status: r.status,
      turnCount: r.turn_count,
      scores,
      avgScore:
        values.length > 0
          ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
          : null,
      createdAt: r.created_at,
    };
  });
}

export function getRunDetail(userId: string, runId: string): RunState {
  const row = loadRun(userId, runId);
  const scenario = getScenario(row.scenario_key);
  if (!scenario) throw new Error("场景不存在");
  return toState(row, scenario);
}
