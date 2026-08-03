/**
 * 任务与周计划
 *
 * 核心约束：周计划总工时不能超过用户声明的可投入时间。
 * 排一份做不完的计划比不排更糟——它会让人觉得自己失败，
 * 然后彻底放弃。所以宁可少排，也不超载。
 */
import { all, one, run, tx, newId, nowIso, parseJson } from "@/lib/db/query";
import { readConstraints } from "./path-recall";
import { ADAPT_THRESHOLDS, mondayOf } from "./pacing";

export interface TaskRow {
  id: string;
  unitId: string | null;
  unitTitle: string | null;
  title: string;
  detail: string | null;
  acceptance: string | null;
  estHours: number;
  difficulty: number;
  dueDate: string | null;
  status: string;
  completedAt: string | null;
  actualHours: number | null;
  createdAt: string;
}

export function listTasks(userId: string): TaskRow[] {
  return all<{
    id: string;
    unit_id: string | null;
    unit_title: string | null;
    title: string;
    detail: string | null;
    acceptance: string | null;
    est_hours: number;
    difficulty: number;
    due_date: string | null;
    status: string;
    completed_at: string | null;
    actual_hours: number | null;
    created_at: string;
  }>(
    `SELECT t.id, t.unit_id, u.title AS unit_title, t.title, t.detail,
            t.acceptance, t.est_hours, t.difficulty, t.due_date, t.status,
            t.completed_at, t.actual_hours, t.created_at
     FROM tasks t
     LEFT JOIN learning_units u ON u.id = t.unit_id
     WHERE t.user_id = ?
     ORDER BY
       CASE t.status WHEN 'doing' THEN 0 WHEN 'todo' THEN 1
                     WHEN 'overdue' THEN 2 WHEN 'done' THEN 3 ELSE 4 END,
       t.due_date IS NULL, t.due_date, t.created_at`,
    userId
  ).map((t) => ({
    id: t.id,
    unitId: t.unit_id,
    unitTitle: t.unit_title,
    title: t.title,
    detail: t.detail,
    acceptance: t.acceptance,
    estHours: t.est_hours,
    difficulty: t.difficulty,
    dueDate: t.due_date,
    status: t.status,
    completedAt: t.completed_at,
    actualHours: t.actual_hours,
    createdAt: t.created_at,
  }));
}

/** 把逾期未完成的任务自动标记为 overdue，供难度自适应参考 */
export function markOverdue(userId: string): number {
  const today = new Date().toISOString().slice(0, 10);
  const r = run(
    `UPDATE tasks SET status = 'overdue', updated_at = ?
     WHERE user_id = ? AND status IN ('todo','doing')
       AND due_date IS NOT NULL AND due_date < ?`,
    nowIso(),
    userId,
    today
  );
  return r.changes;
}

// ── 周计划生成 ──────────────────────────────────────────────
export interface WeekPlanResult {
  weekStart: string;
  budgetHours: number;
  plannedHours: number;
  created: TaskRow[];
  /** 本周工时不够，排不进来 */
  skippedForCapacity: Array<{ title: string; estHours: number }>;
  /** 工时够，但受「同一单元每周最多 2 块」限制留到下周 */
  deferredByPacing: Array<{ title: string; remainingChunks: number }>;
  /** 本周涉及几个不同的学习单元 */
  unitsCovered: number;
  notes: string[];
}


/**
 * 把学习单元拆成本周任务
 *
 * 拆分逻辑：单元工时可能是 14 小时，一周只有 10 小时，
 * 所以按「每个任务不超过 4 小时」切块——太大的任务容易一直拖着不开始。
 */
export function generateWeekPlan(userId: string): WeekPlanResult {
  const constraints = readConstraints(userId);
  const weekStart = mondayOf();
  const notes: string[] = [];

  return tx(() => {
    // 本周已排的工时
    const existing = all<{ est_hours: number }>(
      `SELECT est_hours FROM tasks
       WHERE user_id = ? AND status IN ('todo','doing')
         AND due_date >= ? AND due_date < date(?, '+7 days')`,
      userId,
      weekStart,
      weekStart
    );
    const alreadyPlanned = existing.reduce((s, t) => s + t.est_hours, 0);

    // 难度自适应：看上两周的完成情况决定这周排多少
    const recent = all<{ status: string; est_hours: number; actual_hours: number | null }>(
      `SELECT status, est_hours, actual_hours FROM tasks
       WHERE user_id = ? AND due_date >= date(?, '-14 days') AND due_date < ?`,
      userId,
      weekStart,
      weekStart
    );

    // 阈值从 review.ts 引入，与周复盘里给用户的说法共用同一套定义。
    // 各写一套会导致复盘说「下周降载 30%」而实际排出来没降。
    let capacityFactor = 1;
    if (recent.length >= ADAPT_THRESHOLDS.minSampleSize) {
      const done = recent.filter((t) => t.status === "done").length;
      const rate = done / recent.length;
      if (rate < ADAPT_THRESHOLDS.lowCompletion) {
        capacityFactor = ADAPT_THRESHOLDS.downFactor;
        notes.push(
          `上两周完成率 ${Math.round(rate * 100)}%，本周自动降载到 ${
            ADAPT_THRESHOLDS.downFactor * 100
          }%——连续完不成会打击信心，先把节奏调到能稳定完成再加量`
        );
      } else if (rate >= ADAPT_THRESHOLDS.highCompletion) {
        capacityFactor = ADAPT_THRESHOLDS.upFactor;
        notes.push(
          `上两周完成率 ${Math.round(rate * 100)}%，本周自动加码 ${Math.round(
            (ADAPT_THRESHOLDS.upFactor - 1) * 100
          )}%`
        );
      }
    }

    const budgetHours = Math.round(constraints.weeklyHours * capacityFactor * 10) / 10;
    let remaining = budgetHours - alreadyPlanned;

    if (remaining <= 0) {
      return {
        weekStart,
        budgetHours,
        plannedHours: alreadyPlanned,
        created: [],
        skippedForCapacity: [],
        deferredByPacing: [],
        unitsCovered: 0,
        notes: [
          ...notes,
          `本周已排 ${alreadyPlanned} 小时，已达到 ${budgetHours} 小时上限，不再新增`,
        ],
      };
    }

    // 取当前激活路径里最靠前的未完成单元
    const units = all<{
      id: string;
      title: string;
      objective: string;
      est_hours: number;
      skill_id: string | null;
      phase_seq: number;
      unit_seq: number;
      resources: string | null;
    }>(
      `SELECT u.id, u.title, u.objective, u.est_hours, u.skill_id,
              p.seq AS phase_seq, u.seq AS unit_seq, u.resources
       FROM learning_units u
       JOIN path_phases p ON p.id = u.phase_id
       JOIN career_paths c ON c.id = p.path_id
       WHERE c.user_id = ? AND c.is_active = 1 AND u.status = 'pending'
         AND NOT EXISTS (
           SELECT 1 FROM tasks t
           WHERE t.unit_id = u.id AND t.status IN ('todo','doing','done')
         )
       ORDER BY p.seq, u.seq`,
      userId
    );

    if (units.length === 0) {
      return {
        weekStart,
        budgetHours,
        plannedHours: alreadyPlanned,
        created: [],
        skippedForCapacity: [],
        deferredByPacing: [],
        unitsCovered: 0,
        notes: [
          ...notes,
          "当前路径里没有待排的学习单元。可能都排过了，或者还没生成路径",
        ],
      };
    }

    const created: TaskRow[] = [];
    const skipped: WeekPlanResult["skippedForCapacity"] = [];
    const deferred: WeekPlanResult["deferredByPacing"] = [];
    const ts = nowIso();
    const MAX_TASK_HOURS = 4;
    // 同一个学习单元一周最多排 2 块。
    // 否则一个工时高的单元会把整周占满（实测出现过一周三个任务
    // 全是同一技能的 1/7、2/7、3/7），一旦卡在这一项，整周就停摆。
    const MAX_CHUNKS_PER_UNIT_PER_WEEK = 2;

    // 统计各技能名出现次数，只给重名的加阶段号后缀
    const unitTitleCounts = new Map<string, number>();
    for (const u of units) {
      unitTitleCounts.set(u.title, (unitTitleCounts.get(u.title) ?? 0) + 1);
    }

    // 截止日期在本周内错开分布，避免全堆在周末
    let dayOffset = 1;

    for (const u of units) {
      if (remaining <= 0.5) {
        skipped.push({
          title:
            unitTitleCounts.get(u.title)! > 1
              ? `${u.title}（阶段 ${u.phase_seq}）`
              : u.title,
          estHours: u.est_hours,
        });
        continue;
      }

      const resources = parseJson<Array<{ title: string; kind: string; hours: number }>>(
        u.resources,
        []
      );

      // 同一技能可能在多个阶段各有一个单元（达标线不同）。
      // 报告里只写技能名会让人以为是同一件事重复出现，
      // 加上阶段号才分得清。
      const unitLabel =
        unitTitleCounts.get(u.title)! > 1
          ? `${u.title}（阶段 ${u.phase_seq}）`
          : u.title;

      // 把单元切成不超过 4 小时的块
      const chunkCount = Math.max(1, Math.ceil(u.est_hours / MAX_TASK_HOURS));
      const perChunk = Math.round((u.est_hours / chunkCount) * 10) / 10;
      const thisWeekChunks = Math.min(
        chunkCount,
        MAX_CHUNKS_PER_UNIT_PER_WEEK
      );
      // 本单元这周实际排进去了几块。记账统一放在循环结束后做一次，
      // 放在循环里会每轮都记一条，产生重复条目。
      let scheduledThisUnit = 0;

      for (let i = 0; i < thisWeekChunks; i++) {
        if (remaining < perChunk * 0.6) break;

        const due = new Date(weekStart);
        due.setDate(due.getDate() + Math.min(6, dayOffset));
        dayOffset += 2;
        if (dayOffset > 6) dayOffset = 1;

        const res = resources[i % Math.max(1, resources.length)];
        const chunkTitle =
          chunkCount === 1
            ? u.title
            : `${u.title}（${i + 1}/${chunkCount}）`;

        const taskId = newId("t");
        run(
          `INSERT INTO tasks
            (id, user_id, unit_id, title, detail, acceptance, est_hours,
             difficulty, due_date, status, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,'todo',?,?)`,
          taskId,
          userId,
          u.id,
          chunkTitle,
          res
            ? `建议材料：${res.title}（${res.kind}，约 ${res.hours} 小时）`
            : u.objective,
          // 验收标准必须可判定，不写「学完」
          chunkCount === 1
            ? `能向他人讲清「${u.title}」的核心概念，并完成一个可运行的小例子`
            : `完成本块对应的材料，并记录 3 条自己原来理解错的地方`,
          perChunk,
          // 难度按剩余差距粗估：差距大的更难
          Math.min(5, Math.max(1, Math.ceil(u.est_hours / 8))),
          due.toISOString().slice(0, 10),
          ts,
          ts
        );
        remaining -= perChunk;

        created.push({
          id: taskId,
          unitId: u.id,
          unitTitle: u.title,
          title: chunkTitle,
          detail: null,
          acceptance: null,
          estHours: perChunk,
          difficulty: 2,
          dueDate: due.toISOString().slice(0, 10),
          status: "todo",
          completedAt: null,
          actualHours: null,
          createdAt: ts,
        });
        scheduledThisUnit++;
      }

      if (scheduledThisUnit > 0) {
        // 有任务了才标为进行中
        run(`UPDATE learning_units SET status = 'active' WHERE id = ?`, u.id);
        if (chunkCount > scheduledThisUnit) {
          deferred.push({
            title: unitLabel,
            remainingChunks: chunkCount - scheduledThisUnit,
          });
        }
      } else {
        // 一块都没排上：是工时不够，不是节奏限制
        skipped.push({ title: unitLabel, estHours: u.est_hours });
      }
    }

    const unitsCovered = new Set(created.map((t) => t.unitId)).size;

    notes.push(
      `按每周 ${constraints.weeklyHours} 小时的可投入时间排布，` +
        `本周共排 ${Math.round((budgetHours - remaining) * 10) / 10} 小时，` +
        `覆盖 ${unitsCovered} 个学习单元。` +
        `单个任务不超过 ${MAX_TASK_HOURS} 小时——太大的任务容易一直拖着不开始`
    );

    if (deferred.length > 0) {
      notes.push(
        `同一单元每周最多排 ${MAX_CHUNKS_PER_UNIT_PER_WEEK} 块，` +
          `${deferred.map((d) => d.title).join("、")} 的剩余部分留到下周。` +
          `这样一周里有几件不同的事，卡在某一项时不至于整周停摆`
      );
    }

    return {
      weekStart,
      budgetHours,
      plannedHours: Math.round((alreadyPlanned + (budgetHours - remaining)) * 10) / 10,
      created,
      skippedForCapacity: skipped,
      deferredByPacing: deferred,
      unitsCovered,
      notes,
    };
  });
}

// ── 任务状态流转 ────────────────────────────────────────────
export function updateTaskStatus(
  userId: string,
  taskId: string,
  status: "todo" | "doing" | "done" | "dropped",
  actualHours?: number
): { unitCompleted: boolean; unitTitle: string | null } {
  return tx(() => {
    const task = one<{ unit_id: string | null }>(
      `SELECT unit_id FROM tasks WHERE id = ? AND user_id = ?`,
      taskId,
      userId
    );
    if (!task) throw new Error("任务不存在或无权访问");

    const ts = nowIso();
    run(
      `UPDATE tasks SET status = ?, completed_at = ?, actual_hours = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      status,
      status === "done" ? ts : null,
      actualHours ?? null,
      ts,
      taskId,
      userId
    );

    // 单元下所有任务都完成时，单元也标完成
    if (status === "done" && task.unit_id) {
      const pending = one<{ c: number }>(
        `SELECT COUNT(*) AS c FROM tasks
         WHERE unit_id = ? AND status NOT IN ('done','dropped')`,
        task.unit_id
      )?.c ?? 0;

      if (pending === 0) {
        run(
          `UPDATE learning_units SET status = 'done' WHERE id = ?`,
          task.unit_id
        );
        const u = one<{ title: string }>(
          `SELECT title FROM learning_units WHERE id = ?`,
          task.unit_id
        );
        return { unitCompleted: true, unitTitle: u?.title ?? null };
      }
    }

    return { unitCompleted: false, unitTitle: null };
  });
}

// ── 打卡 ────────────────────────────────────────────────────
export interface CheckinStats {
  total: number;
  streak: number;
  thisWeekMinutes: number;
  recent: Array<{ date: string; minutes: number; mood: string | null; note: string | null }>;
}

export function checkinStats(userId: string): CheckinStats {
  const rows = all<{ date: string; minutes: number; mood: string | null; note: string | null }>(
    `SELECT date, minutes, mood, note FROM checkins
     WHERE user_id = ? ORDER BY date DESC LIMIT 120`,
    userId
  );

  // 连续天数：从今天或昨天往回数
  let streak = 0;
  const dates = new Set(rows.map((r) => r.date));
  const cursor = new Date();
  if (!dates.has(cursor.toISOString().slice(0, 10))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dates.has(cursor.toISOString().slice(0, 10))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  const weekStart = mondayOf();
  const thisWeek = rows
    .filter((r) => r.date >= weekStart)
    .reduce((s, r) => s + r.minutes, 0);

  return {
    total: rows.length,
    streak,
    thisWeekMinutes: thisWeek,
    recent: rows.slice(0, 30),
  };
}

export function saveCheckin(
  userId: string,
  input: { minutes: number; mood?: string; note?: string; date?: string }
): CheckinStats {
  const date = input.date ?? new Date().toISOString().slice(0, 10);
  run(
    `INSERT INTO checkins (id, user_id, date, minutes, mood, note, created_at)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(user_id, date) DO UPDATE SET
       minutes = excluded.minutes,
       mood = excluded.mood,
       note = excluded.note`,
    newId("ck"),
    userId,
    date,
    input.minutes,
    input.mood ?? null,
    input.note ?? null,
    nowIso()
  );
  return checkinStats(userId);
}

// 从 pacing 再导出，让已有的 import 路径继续可用
export { mondayOf };
