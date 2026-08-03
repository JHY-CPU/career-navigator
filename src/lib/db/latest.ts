/**
 * 「每组取最新一条」的正确写法
 *
 * 原来到处用的是这个模式：
 *   INNER JOIN (SELECT dim, MAX(created_at) mx ... GROUP BY dim) l
 *     ON l.dim = sa.dimension AND l.mx = sa.created_at
 *
 * 它有个隐蔽缺陷：时间戳相同时会匹配到多行。
 * 实测后果——同一请求里重复提交同一技能（70 分然后 20 分），
 * 两条记录时间戳一致，维度均分被算成 (70+20+60)/3=50，
 * 而正确答案是 (20+60)/2=40。被丢弃的旧值仍在污染结果。
 *
 * 时间戳相同不是只有重复提交才会出现：saveProfilePatch 一次写入的
 * 多条记录共用同一个 nowIso()，两个请求落在同一毫秒也会撞上。
 *
 * 用 ROW_NUMBER() 按 (created_at DESC, id DESC) 排序取第一名，
 * 保证每组恰好一行。id 作为决胜键，因为它单调性不保证但唯一，
 * 足以让结果确定而不是随机取一条。
 */

/**
 * 生成「按 groupCol 分组、每组取最新一行」的子查询
 *
 * @param table 表名（内部拼接，只接受本文件调用方传入的字面量，不来自用户输入）
 * @param groupCol 分组列
 * @param selectCols 需要带出的列
 * @param where 附加条件，用 ? 占位
 */
export function latestPerGroup(
  table: string,
  groupCol: string,
  selectCols: string[],
  where: string
): string {
  const cols = selectCols.join(", ");
  return `SELECT ${cols} FROM (
      SELECT ${cols},
             ROW_NUMBER() OVER (
               PARTITION BY ${groupCol}
               ORDER BY created_at DESC, id DESC
             ) AS _rn
      FROM ${table}
      WHERE ${where}
    ) WHERE _rn = 1`;
}

/** 用户各维度最新评分（排除 skill: 前缀的技能级记录） */
export const LATEST_DIMENSION_SCORES = latestPerGroup(
  "skill_assessments",
  "dimension",
  ["dimension", "score"],
  "user_id = ? AND dimension NOT LIKE 'skill:%'"
);

/** 用户各技能最新自评（只要 skill: 前缀的） */
export const LATEST_SKILL_SCORES = latestPerGroup(
  "skill_assessments",
  "dimension",
  ["dimension", "score"],
  "user_id = ? AND dimension LIKE 'skill:%'"
);

/** 用户各技能最新自评，带评估时间（半衰期衰减要用） */
export const LATEST_SKILL_SCORES_WITH_TIME = latestPerGroup(
  "skill_assessments",
  "dimension",
  ["dimension", "score", "created_at"],
  "user_id = ? AND dimension LIKE 'skill:%'"
);

/** 各授权范围的最新表态 */
export const LATEST_CONSENTS = latestPerGroup(
  "consents",
  "scope",
  ["scope", "granted", "version", "created_at"],
  "user_id = ?"
);
