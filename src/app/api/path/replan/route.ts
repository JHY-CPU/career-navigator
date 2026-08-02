/**
 * 局部重规划：POST /api/path/replan
 *
 * 对应赛题的「路径可细化、可调整」。关键是「局部」——
 * 改一个阶段不推翻整条路径，只重算受影响的下游部分。
 * 全量重生成会丢掉用户已经完成的进度和手工调整过的内容。
 *
 * 支持四类操作：
 *   skip_unit     跳过某个学习单元（已掌握或不需要）
 *   adjust_phase  调整某阶段的时长
 *   insert_unit   在某阶段插入一个技能单元
 *   shift_after   某阶段延期后，顺延其后所有阶段
 */
import { z } from "zod";
import { authedBody } from "@/lib/api/handler";
import { run, one, all, tx, newId, nowIso } from "@/lib/db/query";
import { resourcesForSkills, readConstraints } from "@/lib/domain/path-recall";
import { currentSkills } from "@/lib/domain/profile";
import { readActivePath, phaseMonths } from "@/lib/domain/path-generate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("skip_unit"),
    unitId: z.string().min(1),
    reason: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal("adjust_phase"),
    phaseId: z.string().min(1),
    newEndMonth: z.number().int().min(1).max(72),
  }),
  z.object({
    action: z.literal("insert_unit"),
    phaseId: z.string().min(1),
    skillId: z.string().min(1),
  }),
  z.object({
    action: z.literal("shift_after"),
    phaseId: z.string().min(1),
    months: z.number().int().min(-12).max(24),
  }),
]);

/** 确认这个阶段/单元真属于当前用户，防越权改别人的路径 */
function assertOwnPhase(userId: string, phaseId: string): { pathId: string } {
  const row = one<{ path_id: string }>(
    `SELECT p.path_id FROM path_phases p
     JOIN career_paths c ON c.id = p.path_id
     WHERE p.id = ? AND c.user_id = ?`,
    phaseId,
    userId
  );
  if (!row) throw new Error("阶段不存在或无权访问");
  return { pathId: row.path_id };
}

function assertOwnUnit(userId: string, unitId: string): { phaseId: string } {
  const row = one<{ phase_id: string }>(
    `SELECT u.phase_id FROM learning_units u
     JOIN path_phases p ON p.id = u.phase_id
     JOIN career_paths c ON c.id = p.path_id
     WHERE u.id = ? AND c.user_id = ?`,
    unitId,
    userId
  );
  if (!row) throw new Error("学习单元不存在或无权访问");
  return { phaseId: row.phase_id };
}

export const POST = authedBody(ActionSchema, (input, user) => {
  const ts = nowIso();

  return tx(() => {
    const affected: string[] = [];
    // 各分支都会填上自己操作的阶段，最后用它更新路径修改时间
    let touchedPhaseId = "";

    if (input.action === "skip_unit") {
      const { phaseId } = assertOwnUnit(user.id, input.unitId);
      touchedPhaseId = phaseId;
      run(
        `UPDATE learning_units SET status = 'skipped' WHERE id = ?`,
        input.unitId
      );
      affected.push("该学习单元已标记为跳过");

      // 重算所在阶段的预估工时与时长
      const remaining = all<{ est_hours: number }>(
        `SELECT est_hours FROM learning_units
         WHERE phase_id = ? AND status != 'skipped'`,
        phaseId
      );
      const hours = remaining.reduce((s, r) => s + r.est_hours, 0);
      const c = readConstraints(user.id);
      const ph = one<{ start_month: number; end_month: number }>(
        `SELECT start_month, end_month FROM path_phases WHERE id = ?`,
        phaseId
      );
      if (ph) {
        // 用与生成路径完全相同的口径重算，否则跳过一个单元
        // 就能把阶段时长压到不合理的短
        const newEnd = ph.start_month + phaseMonths(hours, c.weeklyHours, typicalMonthsFor(phaseId));
        const delta = newEnd - ph.end_month;
        run(
          `UPDATE path_phases SET end_month = ? WHERE id = ?`,
          newEnd,
          phaseId
        );
        if (delta !== 0) {
          // 只顺延下游阶段，上游与已完成的不动
          shiftDownstream(user.id, phaseId, delta);
          affected.push(
            `所在阶段时长由 ${ph.end_month - ph.start_month} 个月调整为 ${
              newEnd - ph.start_month
            } 个月，后续阶段已${delta > 0 ? "顺延" : "提前"} ${Math.abs(delta)} 个月`
          );
        } else {
          affected.push("阶段时长不变：剩余工时仍在该阶段的合理时长区间内");
        }
      }
    }

    if (input.action === "adjust_phase") {
      assertOwnPhase(user.id, input.phaseId);
      touchedPhaseId = input.phaseId;
      const ph = one<{ start_month: number; end_month: number }>(
        `SELECT start_month, end_month FROM path_phases WHERE id = ?`,
        input.phaseId
      );
      if (!ph) throw new Error("阶段不存在");
      if (input.newEndMonth <= ph.start_month) {
        throw new Error("结束月份必须晚于开始月份");
      }
      const delta = input.newEndMonth - ph.end_month;
      run(
        `UPDATE path_phases SET end_month = ? WHERE id = ?`,
        input.newEndMonth,
        input.phaseId
      );
      shiftDownstream(user.id, input.phaseId, delta);
      affected.push(
        `阶段时长调整为 ${input.newEndMonth - ph.start_month} 个月，后续阶段顺延 ${delta} 个月`
      );
    }

    if (input.action === "insert_unit") {
      assertOwnPhase(user.id, input.phaseId);
      touchedPhaseId = input.phaseId;
      const skill = one<{ name: string; dimension: string }>(
        `SELECT name, dimension FROM skills WHERE id = ?`,
        input.skillId
      );
      if (!skill) throw new Error("技能不存在");

      const dup = one<{ id: string }>(
        `SELECT id FROM learning_units WHERE phase_id = ? AND skill_id = ?`,
        input.phaseId,
        input.skillId
      );
      if (dup) throw new Error("该阶段已包含这个技能单元");

      const maxSeq =
        one<{ m: number }>(
          `SELECT COALESCE(MAX(seq), 0) AS m FROM learning_units WHERE phase_id = ?`,
          input.phaseId
        )?.m ?? 0;

      const mine = currentSkills(user.id);
      const current = mine[input.skillId] ?? 0;
      // 没有目标岗位基准时，按「提升到 70 分」作为默认目标
      const bar =
        one<{ bar: number }>(
          `SELECT rs.bar FROM role_skills rs
           JOIN path_phases p ON p.target_role_id = rs.role_id
           WHERE p.id = ? AND rs.skill_id = ?`,
          input.phaseId,
          input.skillId
        )?.bar ?? 70;

      const gap = Math.max(0, bar - current);
      const estHours = Math.round((gap / 10) * 4 * 10) / 10;
      const c = readConstraints(user.id);
      const res = (resourcesForSkills([input.skillId], 2).get(input.skillId) ?? [])
        .filter((r) => c.budgetYuan > 0 || r.isFree);

      run(
        `INSERT INTO learning_units
          (id, phase_id, seq, title, skill_id, objective, est_hours,
           resources, status, created_at)
         VALUES (?,?,?,?,?,?,?,?,'pending',?)`,
        newId("u"),
        input.phaseId,
        maxSeq + 1,
        skill.name,
        input.skillId,
        `把「${skill.name}」从当前 ${current} 分提到 ${bar} 分`,
        estHours,
        JSON.stringify(
          res.map((r) => ({
            kind: r.kind,
            title: r.title,
            url: r.url,
            provider: r.provider,
            hours: r.hours,
            isFree: r.isFree,
            isSimulated: r.isSimulated,
          }))
        ),
        ts
      );
      affected.push(
        `已插入「${skill.name}」学习单元，预估 ${estHours} 小时，配了 ${res.length} 个资源`
      );
    }

    if (input.action === "shift_after") {
      assertOwnPhase(user.id, input.phaseId);
      touchedPhaseId = input.phaseId;
      shiftDownstream(user.id, input.phaseId, input.months);
      affected.push(
        `${input.phaseId} 之后的阶段已${input.months > 0 ? "顺延" : "提前"} ${Math.abs(
          input.months
        )} 个月`
      );
    }

    // 更新路径的修改时间
    const pathId = touchedPhaseId
      ? one<{ path_id: string }>(
          `SELECT path_id FROM path_phases WHERE id = ?`,
          touchedPhaseId
        )?.path_id
      : undefined;
    if (pathId) {
      run(`UPDATE career_paths SET updated_at = ? WHERE id = ?`, ts, pathId);
    }

    return {
      ok: true,
      affected,
      /** 返回重算后的完整路径，前端直接替换即可 */
      path: readActivePath(user.id),
      note: "只重算了受影响的下游部分，已完成的进度与手工调整未被覆盖",
    };
  });
});

/**
 * 取该阶段对应转岗关系的典型耗时
 *
 * 阶段的时长下限来自图谱里这段转岗的典型耗时。查不到（如原地深耕
 * 阶段）时返回 12 个月作为基准，与生成时的处理保持一致。
 */
function typicalMonthsFor(phaseId: string): number {
  const row = one<{ typical_months: number }>(
    `SELECT t.typical_months
     FROM path_phases p
     JOIN path_phases prev
       ON prev.path_id = p.path_id AND prev.seq = p.seq - 1
     JOIN role_transitions t
       ON t.from_role_id = prev.target_role_id AND t.to_role_id = p.target_role_id
     WHERE p.id = ?`,
    phaseId
  );
  if (row) return row.typical_months;

  // 首个阶段：起点岗位不在 path_phases 里，按当前岗位推断的转岗边找
  const first = one<{ typical_months: number }>(
    `SELECT t.typical_months
     FROM path_phases p
     JOIN career_paths c ON c.id = p.path_id
     JOIN role_transitions t ON t.to_role_id = p.target_role_id
     WHERE p.id = ? AND p.seq = 1
     ORDER BY t.typical_months LIMIT 1`,
    phaseId
  );
  return first?.typical_months ?? 12;
}

/** 把某阶段之后的所有阶段整体平移 */
function shiftDownstream(userId: string, phaseId: string, months: number) {
  if (months === 0) return;
  const anchor = one<{ path_id: string; seq: number }>(
    `SELECT path_id, seq FROM path_phases WHERE id = ?`,
    phaseId
  );
  if (!anchor) return;

  run(
    `UPDATE path_phases
     SET start_month = start_month + ?, end_month = end_month + ?
     WHERE path_id = ? AND seq > ?`,
    months,
    months,
    anchor.path_id,
    anchor.seq
  );
}
