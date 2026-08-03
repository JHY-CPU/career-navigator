/**
 * 画像读写
 *
 * 技能自评写入 skill_assessments 而不是覆盖字段，保留时间序列，
 * 这样成长轨迹和「今昔对比」才有数据可用。
 */
import { all, one, run, tx, newId, nowIso, parseJson } from "@/lib/db/query";
import {
  LATEST_SKILL_SCORES,
  LATEST_DIMENSION_SCORES,
} from "@/lib/db/latest";
import {
  computeCompleteness,
  completenessBreakdown,
  nextBestAction,
  type ProfilePatch,
  type ProfileFields,
} from "./onboarding";
import { DIMENSION_KEYS, normalizeRadar, type DimensionKey } from "./dimensions";

function readFields(userId: string): ProfileFields {
  const row = one<{
    stage: string | null;
    city: string | null;
    education: string | null;
    experience: string | null;
    interests: string | null;
    constraints: string | null;
    target_role_id: string | null;
  }>(
    `SELECT stage, city, education, experience, interests, constraints, target_role_id
     FROM profiles WHERE user_id = ?`,
    userId
  );

  const skillCount =
    one<{ c: number }>(
      `SELECT COUNT(DISTINCT dimension) AS c FROM skill_assessments
       WHERE user_id = ? AND dimension LIKE 'skill:%'`,
      userId
    )?.c ?? 0;

  return {
    stage: row?.stage ?? null,
    city: row?.city ?? null,
    education: parseJson<unknown>(row?.education, null),
    experience: parseJson<unknown>(row?.experience, null),
    interests: parseJson<unknown>(row?.interests, null),
    constraints: parseJson<unknown>(row?.constraints, null),
    target_role_id: row?.target_role_id ?? null,
    skillCount,
  };
}

/**
 * 由技能自评反推维度分
 *
 * 逻辑：某维度下用户评过的技能取加权平均。没评过技能的维度保留原值，
 * 不强行归零——「没自评」和「能力为零」是两件事。
 */
function recomputeDimensions(userId: string): void {
  const ts = nowIso();
  const rows = all<{ skill_id: string; score: number; dimension: string }>(
    `SELECT REPLACE(latest.dimension, 'skill:', '') AS skill_id,
            latest.score, s.dimension
     FROM (${LATEST_SKILL_SCORES}) latest
     JOIN skills s ON s.id = REPLACE(latest.dimension, 'skill:', '')`,
    userId
  );

  const buckets = new Map<string, number[]>();
  for (const r of rows) {
    if (!buckets.has(r.dimension)) buckets.set(r.dimension, []);
    buckets.get(r.dimension)!.push(r.score);
  }

  for (const [dim, scores] of buckets) {
    if (!(DIMENSION_KEYS as string[]).includes(dim)) continue;
    const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
    run(
      `INSERT INTO skill_assessments
        (id, user_id, dimension, score, source, evidence, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      newId("as"),
      userId,
      dim,
      avg,
      "self",
      `由该维度下 ${scores.length} 项技能自评平均得出`,
      ts
    );
  }
}

export interface SaveResult {
  completeness: number;
  breakdown: ReturnType<typeof completenessBreakdown>;
  nextBest: ReturnType<typeof nextBestAction>;
  updatedFields: string[];
}

export function saveProfilePatch(
  userId: string,
  patch: ProfilePatch
): SaveResult {
  return tx(() => {
    const ts = nowIso();
    const sets: string[] = [];
    const vals: Array<string | number | null> = [];
    const updated: string[] = [];

    const put = (col: string, val: string | number | null, label: string) => {
      sets.push(`${col} = ?`);
      vals.push(val);
      updated.push(label);
    };

    if (patch.stage !== undefined) put("stage", patch.stage, "职业阶段");
    if (patch.age_band !== undefined) put("age_band", patch.age_band, "年龄区间");
    if (patch.city !== undefined) put("city", patch.city, "城市");
    if (patch.education !== undefined)
      put("education", JSON.stringify(patch.education), "教育背景");
    if (patch.experience !== undefined)
      put("experience", JSON.stringify(patch.experience), "经历");
    if (patch.interests !== undefined)
      put("interests", JSON.stringify(patch.interests), "兴趣测评");
    if (patch.constraints !== undefined)
      put("constraints", JSON.stringify(patch.constraints), "可投入时间");
    if (patch.target_role_id !== undefined)
      put("target_role_id", patch.target_role_id, "目标岗位");
    if (patch.target_note !== undefined)
      put("target_note", patch.target_note, "目标说明");
    if (patch.raw_resume !== undefined)
      put("raw_resume", patch.raw_resume, "简历原文");

    // 确保画像行存在
    run(
      `INSERT OR IGNORE INTO profiles (user_id, completeness, created_at, updated_at)
       VALUES (?,0,?,?)`,
      userId,
      ts,
      ts
    );

    if (sets.length > 0) {
      run(
        `UPDATE profiles SET ${sets.join(", ")}, updated_at = ? WHERE user_id = ?`,
        ...vals,
        ts,
        userId
      );
    }

      // 目标岗位必须真实存在。
    // 实测写入一个不存在的 role_id 后：匹配度 0、无基准、无岗位无课程，
    // 生成路径还会返回 ok:true 但阶段数为 0——用户看到「生成成功」
    // 却拿到一份空路径。外键在这里挡不住（target_role_id 允许为 NULL），
    // 所以在写入前显式校验。
    if (patch.target_role_id !== undefined && patch.target_role_id !== null) {
      const exists = one<{ id: string }>(
        `SELECT id FROM roles WHERE id = ?`,
        patch.target_role_id
      );
      if (!exists) {
        throw new Error(`目标岗位「${patch.target_role_id}」不存在`);
      }
    }

    if (patch.skills && patch.skills.length > 0) {
      // 同一请求里重复提交同一技能要先去重，保留最后一个值。
      // 不去重的话两条记录时间戳相同，被丢弃的旧值仍会参与维度均分计算——
      // 实测提交 sk_js=70 与 sk_js=20 后，hard_skill 被算成
      // (70+20+60)/3=50，而正确答案是 (20+60)/2=40。
      const deduped = new Map<string, number>();
      for (const [skillId, score] of patch.skills) deduped.set(skillId, score);

      for (const [skillId, score] of deduped) {
        run(
          `INSERT INTO skill_assessments
            (id, user_id, dimension, score, source, evidence, created_at)
           VALUES (?,?,?,?,?,?,?)`,
          newId("as"),
          userId,
          `skill:${skillId}`,
          score,
          "self",
          "用户自评",
          ts
        );
      }
      const dupCount = patch.skills.length - deduped.size;
      updated.push(
        `${deduped.size} 项技能自评` +
          (dupCount > 0 ? `（忽略了 ${dupCount} 项重复提交，保留最后一次的值）` : "")
      );
      recomputeDimensions(userId);
    }

    const fields = readFields(userId);
    const completeness = computeCompleteness(fields);
    run(
      `UPDATE profiles SET completeness = ?, updated_at = ? WHERE user_id = ?`,
      completeness,
      ts,
      userId
    );

    return {
      completeness,
      breakdown: completenessBreakdown(fields),
      nextBest: nextBestAction(fields),
      updatedFields: updated,
    };
  });
}

/** 读完整画像用于表单回填 */
export function readProfile(userId: string) {
  const row = one<{
    stage: string | null;
    age_band: string | null;
    city: string | null;
    education: string | null;
    experience: string | null;
    interests: string | null;
    constraints: string | null;
    target_role_id: string | null;
    target_note: string | null;
    raw_resume: string | null;
    completeness: number;
  }>(
    `SELECT stage, age_band, city, education, experience, interests, constraints,
            target_role_id, target_note, raw_resume, completeness
     FROM profiles WHERE user_id = ?`,
    userId
  );

  const skills = all<{ skill_id: string; score: number }>(
    `SELECT REPLACE(dimension, 'skill:', '') AS skill_id, score
     FROM (${LATEST_SKILL_SCORES})`,
    userId
  );

  const fields = readFields(userId);

  return {
    stage: row?.stage ?? null,
    ageBand: row?.age_band ?? null,
    city: row?.city ?? null,
    education: parseJson<Record<string, unknown>>(row?.education, {}),
    experience: parseJson<unknown[]>(row?.experience, []),
    interests: parseJson<Record<string, number>>(row?.interests, {}),
    constraints: parseJson<Record<string, unknown>>(row?.constraints, {}),
    targetRoleId: row?.target_role_id ?? null,
    targetNote: row?.target_note ?? null,
    rawResume: row?.raw_resume ?? null,
    completeness: row?.completeness ?? 0,
    skills: Object.fromEntries(skills.map((s) => [s.skill_id, s.score])),
    breakdown: completenessBreakdown(fields),
    nextBest: nextBestAction(fields),
  };
}

/** 保存一次画像快照，供今昔对比 */
export function snapshotProfile(userId: string, label: string): void {
  const rows = all<{ dimension: string; score: number }>(
    LATEST_DIMENSION_SCORES,
    userId
  );
  const radar = normalizeRadar(
    Object.fromEntries(rows.map((r) => [r.dimension, r.score])) as Partial<
      Record<DimensionKey, number>
    >
  );
  run(
    `INSERT INTO profile_snapshots (id, user_id, label, radar, created_at)
     VALUES (?,?,?,?,?)`,
    newId("snap"),
    userId,
    label,
    JSON.stringify(radar),
    nowIso()
  );
}
