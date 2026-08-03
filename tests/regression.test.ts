/**
 * 回归测试：审计中实测复现过的真实缺陷
 *
 * 每一条都对应一个已经产出错误结果的场景，不是假想的边界。
 * 用内存库，不碰开发数据。
 */
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";

/**
 * 数据库指向内存库，由 npm test 脚本设置 DATABASE_PATH=:memory:
 *
 * 不能在文件里设 process.env 再动态 import——tsx 编译成 CJS，
 * 顶层 await 不可用；而静态 import 会被提升到赋值之前。
 * 所以断言一下，跑错库时立刻失败，而不是悄悄改开发数据。
 */
import { ensureDb } from "../src/lib/db/migrate";
import { run, one, newId, nowIso } from "../src/lib/db/query";
import { seedAll } from "../src/lib/seed";
import { saveProfilePatch } from "../src/lib/domain/profile-write";
import { currentSkills, currentRadarDetailed } from "../src/lib/domain/profile";
import { getConsents, setConsent } from "../src/lib/privacy/consent";
import { updateTaskStatus } from "../src/lib/domain/tasks";

const USER = "u_regression";
let phaseId = "";

before(() => {
  assert.equal(
    process.env.DATABASE_PATH,
    ":memory:",
    "回归测试必须跑在内存库上。请用 npm test 启动，不要直接 tsx --test 单个文件"
  );
  ensureDb();
  seedAll();
  const ts = nowIso();

  run(
    `INSERT OR IGNORE INTO users
      (id, email, display_name, password_hash, is_demo, companion_persona,
       created_at, updated_at)
     VALUES (?,?,?,NULL,0,'coach',?,?)`,
    USER,
    "reg@example.com",
    "回归测试",
    ts,
    ts
  );
  run(
    `INSERT OR IGNORE INTO profiles (user_id, completeness, created_at, updated_at)
     VALUES (?,0,?,?)`,
    USER,
    ts,
    ts
  );
  setConsent(USER, "profile", true);

  const pathId = newId("path");
  phaseId = newId("ph");
  run(
    `INSERT INTO career_paths
      (id, user_id, version, is_active, title, target_role_id, horizon_years,
       created_at, updated_at)
     VALUES (?,?,1,1,'回归路径','role_ai_app',3,?,?)`,
    pathId,
    USER,
    ts,
    ts
  );
  run(
    `INSERT INTO path_phases
      (id, path_id, seq, title, start_month, end_month, goal, created_at)
     VALUES (?,?,1,'阶段一',0,6,'目标',?)`,
    phaseId,
    pathId,
    ts
  );
});

describe("重复提交同一技能不污染维度均分", () => {
  test("同一请求里重复提交，只保留最后一个值", () => {
    // 实测：提交 sk_js=70、sk_js=20、sk_react=60 后 hard_skill 被算成
    // (70+20+60)/3=50，正确答案是 (20+60)/2=40。两条记录时间戳相同，
    // MAX(created_at) 的 join 匹配到多行，被丢弃的旧值仍在参与计算。
    const r = saveProfilePatch(USER, {
      skills: [
        ["sk_js", 70],
        ["sk_js", 20],
        ["sk_react", 60],
      ],
    });

    assert.ok(
      r.updatedFields.some((f) => f.includes("忽略了 1 项重复提交")),
      `应报告去重，实际：${JSON.stringify(r.updatedFields)}`
    );

    assert.equal(currentSkills(USER).sk_js, 20, "应保留最后一次提交的值");
    assert.equal(
      currentRadarDetailed(USER).radar.hard_skill,
      40,
      "维度均分应是 (20+60)/2，不能把被覆盖的 70 算进去"
    );
  });

  test("时间戳相同的多条记录只取确定的一条", () => {
    // 绕过去重直接写库，模拟两个请求落在同一毫秒
    const ts = nowIso();
    for (const [id, score] of [
      ["as_same_a", 10],
      ["as_same_z", 90],
    ] as Array<[string, number]>) {
      run(
        `INSERT INTO skill_assessments
          (id, user_id, dimension, score, source, evidence, created_at)
         VALUES (?,?,?,?,'self','同毫秒写入',?)`,
        id,
        USER,
        "skill:sk_sql",
        score,
        ts
      );
    }

    const cnt =
      one<{ c: number }>(
        `SELECT COUNT(*) AS c FROM skill_assessments
         WHERE user_id = ? AND dimension = 'skill:sk_sql' AND created_at = ?`,
        USER,
        ts
      )?.c ?? 0;
    assert.equal(cnt, 2, "前提：库里确实有两条同时间戳记录");

    // id 作为决胜键，as_same_z > as_same_a
    assert.equal(currentSkills(USER).sk_sql, 90, "应按 id 决胜取到确定的一条");
  });
});

describe("授权状态在时间戳相同时仍然正确", () => {
  test("同一毫秒内先授权后撤回，结果是撤回", () => {
    // 授权判定决定接口能不能调模型。多返回一行的后果是
    // 「撤回后仍被判为已授权」，不能靠 JS 侧覆盖顺序碰运气
    const ts = nowIso();
    run(
      `INSERT INTO consents (id, user_id, scope, granted, version, created_at)
       VALUES ('cs_same_a',?,?,1,'v1',?)`,
      USER,
      "third_party",
      ts
    );
    run(
      `INSERT INTO consents (id, user_id, scope, granted, version, created_at)
       VALUES ('cs_same_z',?,?,0,'v1',?)`,
      USER,
      "third_party",
      ts
    );

    assert.equal(
      getConsents(USER).third_party,
      false,
      "时间戳相同时应按 id 决胜取到确定的一条"
    );
  });

  test("每个 scope 只返回一个布尔值", () => {
    for (const [scope, v] of Object.entries(getConsents(USER))) {
      assert.equal(typeof v, "boolean", `${scope} 应为布尔值`);
    }
  });
});

describe("目标岗位必须真实存在", () => {
  test("写入不存在的 role_id 被拒绝", () => {
    // 实测写入后：匹配度 0、无基准、无岗位无课程，生成路径还返回 ok:true
    // 但阶段数为 0——用户看到「生成成功」却拿到一份空路径，
    // 且不知道该去修什么。外键挡不住（该列允许 NULL），只能显式校验。
    assert.throws(
      () => saveProfilePatch(USER, { target_role_id: "role_does_not_exist" }),
      /不存在/
    );
  });

  test("合法的 role_id 正常写入", () => {
    const r = saveProfilePatch(USER, { target_role_id: "role_ai_app" });
    assert.ok(r.updatedFields.includes("目标岗位"));
  });
});

describe("学习单元状态可双向变化", () => {
  const unitStatus = (id: string) =>
    one<{ status: string }>(`SELECT status FROM learning_units WHERE id = ?`, id)
      ?.status;

  function makeUnit(seq: number, title: string, estHours: number) {
    const unitId = newId("u");
    run(
      `INSERT INTO learning_units
        (id, phase_id, seq, title, skill_id, objective, est_hours, status, created_at)
       VALUES (?,?,?,?,'sk_js','目标',?,'active',?)`,
      unitId,
      phaseId,
      seq,
      title,
      estHours,
      nowIso()
    );
    return unitId;
  }

  function makeTask(unitId: string, estHours: number) {
    const ts = nowIso();
    const taskId = newId("t");
    run(
      `INSERT INTO tasks
        (id, user_id, unit_id, title, est_hours, difficulty, status,
         created_at, updated_at)
       VALUES (?,?,?,'回归任务',?,2,'todo',?,?)`,
      taskId,
      USER,
      unitId,
      estHours,
      ts,
      ts
    );
    return taskId;
  }

  test("任务改回待办时单元不再停留在已完成", () => {
    const unitId = makeUnit(10, "单向状态单元", 3);
    const taskId = makeTask(unitId, 3);

    const done = updateTaskStatus(USER, taskId, "done", 3);
    assert.equal(done.unitCompleted, true, "唯一任务完成应带动单元完成");
    assert.equal(unitStatus(unitId), "done");

    // 实测：原来只处理「全完成 → done」一个方向，改回待办后单元仍是 done。
    // 后果一是路径页显示已完成而任务看板有未完成任务；
    // 后果二更严重——done 的单元再也不会被周计划选中，剩余工作永久无法排期
    updateTaskStatus(USER, taskId, "todo");
    assert.equal(unitStatus(unitId), "active", "有未完成任务时应回到进行中");

    updateTaskStatus(USER, taskId, "done", 3);
    assert.equal(unitStatus(unitId), "done", "再次完成应能回到已完成");
  });

  test("放弃全部任务不等于完成", () => {
    const unitId = makeUnit(11, "全放弃单元", 3);
    const taskId = makeTask(unitId, 3);

    updateTaskStatus(USER, taskId, "dropped");
    const s = unitStatus(unitId);
    assert.notEqual(s, "done", "全部放弃不该被当成已完成");
    assert.equal(s, "pending", "应回到待排，让后续周计划能重新拾起");
  });

  test("多块单元只完成一块时不算完成", () => {
    // 12 小时按 4 小时切块 = 3 块，只拆出并完成 1 块
    const unitId = makeUnit(12, "多块单元", 12);
    const taskId = makeTask(unitId, 4);

    const r = updateTaskStatus(USER, taskId, "done", 4);
    assert.equal(r.unitCompleted, false, "还有 2 块没拆出来，不能算完成");
    assert.equal(
      unitStatus(unitId),
      "active",
      "应保持进行中，后续周计划才会继续排剩余块"
    );
  });
});
