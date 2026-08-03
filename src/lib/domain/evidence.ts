/**
 * 成长证据链
 *
 * 核心取向：证据由用户自己写，AI 不代笔。
 * 面试时被追问「这个具体是你做的哪部分」，AI 编的内容答不上第二层。
 * AI 只做两件事——追问引导（帮用户想清楚该写什么）、汇总成报告。
 *
 * 另一个取向：证据不改雷达图分数。
 * 自评分是「我认为我会」，证据是「我能证明我做过」，两者不是一回事。
 * 把证据折算成分数会让人误以为写得多就等于能力强。
 * 证据的作用是在报告里为每个维度提供实证支撑，以及暴露
 * 「你自评 80 分但一条证据都没有」这种值得警惕的落差。
 */
import { all, one, run, tx, newId, nowIso } from "@/lib/db/query";
import {
  DIMENSIONS,
  DIMENSION_MAP,
  type DimensionKey,
} from "./dimensions";
import { currentRadarDetailed } from "./profile";

export const EVIDENCE_KINDS = {
  project: {
    key: "project",
    label: "项目产出",
    hint: "做出了一个能用的东西",
    prompt: "这个东西现在谁在用？怎么验证它真的能用？",
  },
  decision: {
    key: "decision",
    label: "关键决策",
    hint: "在信息不全时做了一个取舍",
    prompt: "当时有哪几个选项？你为什么排除了其他的？",
  },
  fix: {
    key: "fix",
    label: "问题解决",
    hint: "定位并解决了一个别人没搞定的问题",
    prompt: "问题的根因是什么？你怎么确认找对了根因？",
  },
  share: {
    key: "share",
    label: "对外输出",
    hint: "分享、带人、写文档或做技术评审",
    prompt: "受众是谁？他们之后有什么变化？",
  },
  cert: {
    key: "cert",
    label: "认证与成果",
    hint: "拿到认证、竞赛结果或可公开的成绩",
    prompt: "这个成果的含金量体现在哪？评判标准是什么？",
  },
  setback: {
    key: "setback",
    label: "挫折与复盘",
    hint: "失败过，但想清楚了原因",
    prompt: "如果重做一次，你会在哪一步换做法？",
  },
} as const;

export type EvidenceKind = keyof typeof EVIDENCE_KINDS;

export interface EvidenceRow {
  id: string;
  title: string;
  kind: EvidenceKind;
  kindLabel: string;
  artifact: string;
  artifactUrl: string | null;
  judgment: string | null;
  setback: string | null;
  outcome: string | null;
  strength: number;
  happenedAt: string | null;
  createdAt: string;
  skills: Array<{ id: string; name: string; dimension: DimensionKey }>;
  links: Array<{ targetType: string; targetId: string; label: string }>;
  /** 完整度：六个字段填了几个，用于提示用户还缺什么 */
  completeness: number;
  missingParts: string[];
}

/** 一条证据的说服力构成，写给用户看而不是内部打分 */
export function evidenceQuality(e: {
  artifact: string;
  judgment: string | null;
  setback: string | null;
  outcome: string | null;
  artifactUrl: string | null;
  skillCount: number;
}): { completeness: number; missing: string[] } {
  const checks: Array<[boolean, string]> = [
    [e.artifact.trim().length >= 20, "产出物描述太短，说不清做了什么"],
    [Boolean(e.judgment && e.judgment.trim().length >= 20), "缺当时的取舍判断——这是最能体现你水平的一栏"],
    [Boolean(e.outcome && e.outcome.trim().length > 0), "缺可量化的结果"],
    [Boolean(e.setback && e.setback.trim().length > 0), "缺踩过的坑与改进想法，面试里这题几乎必问"],
    [Boolean(e.artifactUrl && e.artifactUrl.trim().length > 0), "没有可查证的链接"],
    [e.skillCount > 0, "没关联任何技能，报告里不会出现在对应维度下"],
  ];
  const missing = checks.filter(([ok]) => !ok).map(([, msg]) => msg);
  return {
    completeness: Math.round(((checks.length - missing.length) / checks.length) * 100) / 100,
    missing,
  };
}

function hydrate(row: {
  id: string;
  title: string;
  kind: string;
  artifact: string;
  artifact_url: string | null;
  judgment: string | null;
  setback: string | null;
  outcome: string | null;
  strength: number;
  happened_at: string | null;
  created_at: string;
}): EvidenceRow {
  const skills = all<{ id: string; name: string; dimension: string }>(
    `SELECT s.id, s.name, s.dimension
     FROM evidence_skills es JOIN skills s ON s.id = es.skill_id
     WHERE es.evidence_id = ? ORDER BY s.dimension, s.name`,
    row.id
  ).map((s) => ({
    id: s.id,
    name: s.name,
    dimension: s.dimension as DimensionKey,
  }));

  const links = all<{ target_type: string; target_id: string }>(
    `SELECT target_type, target_id FROM evidence_links WHERE evidence_id = ?`,
    row.id
  ).map((l) => ({
    targetType: l.target_type,
    targetId: l.target_id,
    label: linkLabel(l.target_type, l.target_id),
  }));

  const q = evidenceQuality({
    artifact: row.artifact,
    judgment: row.judgment,
    setback: row.setback,
    outcome: row.outcome,
    artifactUrl: row.artifact_url,
    skillCount: skills.length,
  });

  return {
    id: row.id,
    title: row.title,
    kind: row.kind as EvidenceKind,
    kindLabel:
      EVIDENCE_KINDS[row.kind as EvidenceKind]?.label ?? row.kind,
    artifact: row.artifact,
    artifactUrl: row.artifact_url,
    judgment: row.judgment,
    setback: row.setback,
    outcome: row.outcome,
    strength: row.strength,
    happenedAt: row.happened_at,
    createdAt: row.created_at,
    skills,
    links,
    completeness: q.completeness,
    missingParts: q.missing,
  };
}

/** 关联对象的可读名称。查不到就退回 id，不抛错 */
function linkLabel(type: string, id: string): string {
  if (type === "task") {
    return (
      one<{ title: string }>(`SELECT title FROM tasks WHERE id = ?`, id)?.title ??
      id
    );
  }
  if (type === "unit") {
    return (
      one<{ title: string }>(
        `SELECT title FROM learning_units WHERE id = ?`,
        id
      )?.title ?? id
    );
  }
  if (type === "scenario_run") {
    const r = one<{ scenario_key: string }>(
      `SELECT scenario_key FROM scenario_runs WHERE id = ?`,
      id
    );
    return r ? `场景训练：${r.scenario_key}` : id;
  }
  return id;
}

export function listEvidence(userId: string): EvidenceRow[] {
  return all<Parameters<typeof hydrate>[0]>(
    `SELECT id, title, kind, artifact, artifact_url, judgment, setback,
            outcome, strength, happened_at, created_at
     FROM evidence WHERE user_id = ?
     ORDER BY COALESCE(happened_at, created_at) DESC`,
    userId
  ).map(hydrate);
}

export function getEvidence(userId: string, id: string): EvidenceRow | null {
  const row = one<Parameters<typeof hydrate>[0]>(
    `SELECT id, title, kind, artifact, artifact_url, judgment, setback,
            outcome, strength, happened_at, created_at
     FROM evidence WHERE id = ? AND user_id = ?`,
    id,
    userId
  );
  return row ? hydrate(row) : null;
}

export interface EvidenceInput {
  title: string;
  kind: EvidenceKind;
  artifact: string;
  artifactUrl?: string;
  judgment?: string;
  setback?: string;
  outcome?: string;
  strength?: number;
  happenedAt?: string;
  skillIds?: string[];
  links?: Array<{ targetType: string; targetId: string }>;
}

/** 校验关联对象属于本人，防止把别人的任务挂到自己的证据上 */
function assertOwnTarget(
  userId: string,
  targetType: string,
  targetId: string
): void {
  let owned = false;
  if (targetType === "task") {
    owned = Boolean(
      one(`SELECT 1 AS x FROM tasks WHERE id = ? AND user_id = ?`, targetId, userId)
    );
  } else if (targetType === "unit") {
    owned = Boolean(
      one(
        `SELECT 1 AS x FROM learning_units u
         JOIN path_phases p ON p.id = u.phase_id
         JOIN career_paths c ON c.id = p.path_id
         WHERE u.id = ? AND c.user_id = ?`,
        targetId,
        userId
      )
    );
  } else if (targetType === "scenario_run") {
    owned = Boolean(
      one(
        `SELECT 1 AS x FROM scenario_runs WHERE id = ? AND user_id = ?`,
        targetId,
        userId
      )
    );
  } else {
    throw new Error(`不支持的关联类型：${targetType}`);
  }
  if (!owned) throw new Error("关联对象不存在或无权访问");
}

export function createEvidence(userId: string, input: EvidenceInput): string {
  return tx(() => {
    const ts = nowIso();
    const id = newId("ev");

    run(
      `INSERT INTO evidence
        (id, user_id, title, kind, artifact, artifact_url, judgment, setback,
         outcome, strength, happened_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      userId,
      input.title.trim(),
      input.kind,
      input.artifact.trim(),
      input.artifactUrl?.trim() || null,
      input.judgment?.trim() || null,
      input.setback?.trim() || null,
      input.outcome?.trim() || null,
      input.strength ?? 3,
      input.happenedAt || null,
      ts,
      ts
    );

    // 技能去重后写入，避免同一技能重复关联
    for (const skillId of new Set(input.skillIds ?? [])) {
      const exists = one(`SELECT 1 AS x FROM skills WHERE id = ?`, skillId);
      if (!exists) throw new Error(`技能「${skillId}」不存在`);
      run(
        `INSERT OR IGNORE INTO evidence_skills (evidence_id, skill_id) VALUES (?,?)`,
        id,
        skillId
      );
    }

    for (const link of input.links ?? []) {
      assertOwnTarget(userId, link.targetType, link.targetId);
      run(
        `INSERT OR IGNORE INTO evidence_links
          (evidence_id, target_type, target_id, created_at)
         VALUES (?,?,?,?)`,
        id,
        link.targetType,
        link.targetId,
        ts
      );
    }

    return id;
  });
}

export function updateEvidence(
  userId: string,
  id: string,
  input: Partial<EvidenceInput>
): void {
  tx(() => {
    const owned = one(
      `SELECT 1 AS x FROM evidence WHERE id = ? AND user_id = ?`,
      id,
      userId
    );
    if (!owned) throw new Error("证据不存在或无权访问");

    const sets: string[] = [];
    const vals: Array<string | number | null> = [];
    const put = (col: string, v: string | number | null) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };

    if (input.title !== undefined) put("title", input.title.trim());
    if (input.kind !== undefined) put("kind", input.kind);
    if (input.artifact !== undefined) put("artifact", input.artifact.trim());
    if (input.artifactUrl !== undefined)
      put("artifact_url", input.artifactUrl.trim() || null);
    if (input.judgment !== undefined)
      put("judgment", input.judgment.trim() || null);
    if (input.setback !== undefined) put("setback", input.setback.trim() || null);
    if (input.outcome !== undefined) put("outcome", input.outcome.trim() || null);
    if (input.strength !== undefined) put("strength", input.strength);
    if (input.happenedAt !== undefined)
      put("happened_at", input.happenedAt || null);

    if (sets.length > 0) {
      run(
        `UPDATE evidence SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`,
        ...vals,
        nowIso(),
        id
      );
    }

    // 技能是整体替换语义：前端传的是最终状态
    if (input.skillIds !== undefined) {
      run(`DELETE FROM evidence_skills WHERE evidence_id = ?`, id);
      for (const skillId of new Set(input.skillIds)) {
        run(
          `INSERT OR IGNORE INTO evidence_skills (evidence_id, skill_id) VALUES (?,?)`,
          id,
          skillId
        );
      }
    }
  });
}

export function deleteEvidence(userId: string, id: string): void {
  const r = run(`DELETE FROM evidence WHERE id = ? AND user_id = ?`, id, userId);
  if (r.changes === 0) throw new Error("证据不存在或无权访问");
}

// ── 按维度汇总：能力证据报告的核心 ──────────────────────────
export interface DimensionEvidence {
  dimension: DimensionKey;
  label: string;
  color: string;
  selfScore: number;
  assessed: boolean;
  evidenceCount: number;
  /** 该维度下说服力最强的几条 */
  topEvidence: Array<{ id: string; title: string; strength: number }>;
  /** 自评高但没有证据，值得警惕 */
  gapWarning: string | null;
}

export function evidenceByDimension(userId: string): DimensionEvidence[] {
  const { radar, assessed } = currentRadarDetailed(userId);
  const assessedSet = new Set<string>(assessed);

  const rows = all<{
    dimension: string;
    evidence_id: string;
    title: string;
    strength: number;
  }>(
    `SELECT DISTINCT s.dimension, e.id AS evidence_id, e.title, e.strength
     FROM evidence e
     JOIN evidence_skills es ON es.evidence_id = e.id
     JOIN skills s ON s.id = es.skill_id
     WHERE e.user_id = ?
     ORDER BY e.strength DESC`,
    userId
  );

  const byDim = new Map<string, Array<{ id: string; title: string; strength: number }>>();
  for (const r of rows) {
    if (!byDim.has(r.dimension)) byDim.set(r.dimension, []);
    // 同一条证据可能关联同维度的多个技能，去重
    const list = byDim.get(r.dimension)!;
    if (!list.some((x) => x.id === r.evidence_id)) {
      list.push({ id: r.evidence_id, title: r.title, strength: r.strength });
    }
  }

  return DIMENSIONS.map((d) => {
    const list = byDim.get(d.key) ?? [];
    const selfScore = radar[d.key];
    const isAssessed = assessedSet.has(d.key);

    /**
     * 自评与证据的落差提示
     *
     * 这是证据链最有价值的产出之一：自评 80 分却一条证据都没有，
     * 说明这个分数在面试里撑不住。系统不直接改分数（自评是「我认为我会」，
     * 证据是「我能证明」，两者不是一回事），但要把落差指出来。
     */
    let gapWarning: string | null = null;
    if (isAssessed && selfScore >= 60 && list.length === 0) {
      gapWarning = `自评 ${selfScore} 分但没有任何证据支撑。面试被追问时这个分数撑不住，建议补一条具体产出。`;
    } else if (isAssessed && selfScore >= 75 && list.length === 1) {
      gapWarning = `自评 ${selfScore} 分只有 1 条证据，说服力偏薄。`;
    }

    return {
      dimension: d.key,
      label: d.label,
      color: d.color,
      selfScore,
      assessed: isAssessed,
      evidenceCount: list.length,
      topEvidence: list.slice(0, 3),
      gapWarning,
    };
  });
}

/** 概览统计 */
export function evidenceStats(userId: string) {
  const items = listEvidence(userId);
  const byKind: Record<string, number> = {};
  for (const e of items) byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;

  const dims = evidenceByDimension(userId);
  const covered = dims.filter((d) => d.evidenceCount > 0).length;
  const warnings = dims.filter((d) => d.gapWarning !== null);

  return {
    total: items.length,
    byKind,
    dimensionsCovered: covered,
    dimensionsTotal: DIMENSIONS.length,
    avgCompleteness:
      items.length === 0
        ? 0
        : Math.round(
            (items.reduce((s, e) => s + e.completeness, 0) / items.length) * 100
          ) / 100,
    /** 说服力最强的几条，报告开头用 */
    strongest: items
      .slice()
      .sort((a, b) => b.strength - a.strength || b.completeness - a.completeness)
      .slice(0, 5)
      .map((e) => ({ id: e.id, title: e.title, kindLabel: e.kindLabel })),
    gapWarnings: warnings.map((d) => ({
      label: d.label,
      warning: d.gapWarning!,
    })),
  };
}

/** 提示用户「这个已完成的任务还没记证据」 */
export function tasksAwaitingEvidence(userId: string, limit = 5) {
  return all<{ id: string; title: string; completed_at: string | null; acceptance: string | null }>(
    `SELECT t.id, t.title, t.completed_at, t.acceptance
     FROM tasks t
     WHERE t.user_id = ? AND t.status = 'done'
       AND NOT EXISTS (
         SELECT 1 FROM evidence_links el
         WHERE el.target_type = 'task' AND el.target_id = t.id
       )
     ORDER BY t.completed_at DESC
     LIMIT ?`,
    userId,
    limit
  ).map((t) => ({
    id: t.id,
    title: t.title,
    completedAt: t.completed_at,
    acceptance: t.acceptance,
  }));
}

/** 技能清单（前端选择器用），带该技能已有几条证据 */
export function skillsWithEvidenceCount(userId: string) {
  return all<{
    id: string;
    name: string;
    dimension: string;
    cnt: number;
  }>(
    `SELECT s.id, s.name, s.dimension,
            (SELECT COUNT(*) FROM evidence_skills es
              JOIN evidence e ON e.id = es.evidence_id
              WHERE es.skill_id = s.id AND e.user_id = ?) AS cnt
     FROM skills s ORDER BY s.dimension, s.name`,
    userId
  ).map((s) => ({
    id: s.id,
    name: s.name,
    dimension: s.dimension as DimensionKey,
    dimensionLabel: DIMENSION_MAP[s.dimension as DimensionKey]?.label ?? s.dimension,
    evidenceCount: s.cnt,
  }));
}
