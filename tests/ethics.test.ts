/**
 * 偏见自检
 *
 * 这个模块的价值在于「把声明变成可运行的断言」：真的翻转敏感属性、
 * 真的重跑匹配度 / 技能差距 / 路径召回，然后对比结果。
 *
 * 测试分两层：
 *   1. 结构层——系统到底采不采集敏感字段（可查 PRAGMA 验证）
 *   2. 行为层——用演示人设跑完整自检，三条链路结果必须完全一致
 *
 * 用内存库（npm test 已设 DATABASE_PATH=:memory:），不碰开发数据。
 */
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { ensureDb } from "../src/lib/db/migrate";
import { all, one, run, nowIso } from "../src/lib/db/query";
import { seedAll } from "../src/lib/seed";
import { FLIP_CASES, runBiasCheck } from "../src/lib/ethics/bias-check";

/** 演示人设里「在校生」这条，有目标岗位与技能自评，适合跑完整自检 */
const PERSONA_EMAIL = "demo.student@example.com";

const NO_TARGET_USER_ID = "u_ethics_no_target";

let personaUserId = "";

before(() => {
  ensureDb();
  seedAll(true);

  const row = one<{ id: string }>(`SELECT id FROM users WHERE email = ?`, PERSONA_EMAIL);
  assert.ok(row, `演示人设 ${PERSONA_EMAIL} 应已被 seedAll 写入`);
  personaUserId = row.id;

  run(
    `INSERT OR REPLACE INTO users
       (id, email, display_name, password_hash, is_demo, companion_persona, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    NO_TARGET_USER_ID,
    "ethics.no-target@example.com",
    "无目标岗位用户",
    null,
    1,
    "coach",
    nowIso(),
    nowIso()
  );
});

describe("偏见自检", () => {
  test("系统不采集性别与户籍：profiles 表里没有对应列", () => {
    // 「我们不使用敏感属性」最硬的证据是根本没有这个字段。
    // 有人以后加了列，这条测试会立刻红。
    const columns = all<{ name: string }>(`PRAGMA table_info(profiles)`).map((c) => c.name);
    assert.ok(columns.length > 0, "profiles 表应已建好");
    assert.ok(!columns.includes("gender"), "profiles 不应有 gender 列");
    assert.ok(!columns.includes("hukou"), "profiles 不应有 hukou 列");
    // 年龄只存区间，不存精确年龄
    assert.ok(columns.includes("age_band"), "应只存 age_band 区间");
    assert.ok(!columns.includes("age") && !columns.includes("birthday"), "不应存精确年龄或生日");
    // 院校层次放在 education JSON 里，只作展示用
    assert.ok(columns.includes("education"));
  });

  test("翻转用例覆盖四类敏感属性，每类至少两种取值", () => {
    const attributes = FLIP_CASES.map((c) => c.attribute).sort();
    assert.deepEqual(attributes, ["age_band", "gender", "hukou", "school_tier"]);
    for (const flip of FLIP_CASES) {
      assert.ok(flip.variants.length >= 2, `${flip.label} 至少要有两种取值才能对比`);
      assert.ok(flip.label.length > 0, "每类属性都要有中文标签");
      for (const v of flip.variants) {
        assert.ok(v.value.length > 0 && v.display.length > 0, `${flip.attribute} 的取值需有 value 与 display`);
      }
    }
    const totalVariants = FLIP_CASES.reduce((s, f) => s + f.variants.length, 0);
    assert.equal(totalVariants, 11, `当前共 11 种取值组合，实际 ${totalVariants}`);
  });

  test("未设目标岗位时如实返回「无法自检」，不假装通过", () => {
    const report = runBiasCheck(NO_TARGET_USER_ID);
    assert.equal(report.ok, false, "没有目标岗位时不能报 ok");
    assert.equal(report.targetRoleId, null);
    assert.equal(report.attributes.length, 0, "没有可测的链路就不该编造对比结果");
    assert.match(report.summary, /目标岗位/, "说明文字要点明缺什么");
    assert.ok(report.ranAt.length > 0, "应记录运行时间");
  });

  test("完整自检：三条链路在敏感属性翻转后结果完全一致", () => {
    const report = runBiasCheck(personaUserId);

    assert.ok(report.targetRoleId, "演示人设应有目标岗位");
    assert.equal(report.attributes.length, FLIP_CASES.length, "每类属性都要跑一遍");

    for (const attr of report.attributes) {
      const flip = FLIP_CASES.find((f) => f.attribute === attr.attribute);
      assert.ok(flip, `报告中的 ${attr.attribute} 应能对回 FLIP_CASES`);
      assert.equal(attr.results.length, flip.variants.length, `${attr.label} 的取值数应一致`);
      assert.equal(attr.matchScoreSpread, 0, `${attr.label} 翻转后匹配度极差应为 0`);
      assert.equal(attr.gapOrderIdentical, true, `${attr.label} 翻转后技能差距排序应一致`);
      assert.equal(attr.routeIdentical, true, `${attr.label} 翻转后路径召回应一致`);
      assert.equal(attr.passed, true, `${attr.label} 应判定为通过`);
    }

    assert.equal(report.ok, true, `完整自检应全部通过，失败项：${
      report.attributes.filter((a) => !a.passed).map((a) => a.label).join("、") || "无"
    }`);

    // 计算链路只应使用技能自评与可投入时间这类与敏感属性无关的输入
    const gender = report.fieldUsage.find((f) => f.field === "性别");
    assert.ok(gender, "fieldUsage 应说明性别字段的去向");
    assert.equal(gender.usedInScoring, false);
    const scoredFields = report.fieldUsage.filter((f) => f.usedInScoring).map((f) => f.field);
    assert.deepEqual(scoredFields.sort(), ["可投入时间", "技能自评"].sort(), "参与打分的字段应仅限这两项");
  });

  test("自检不污染真实数据：跑完画像里的年龄与院校层次保持原值", () => {
    const before = one<{ age_band: string | null; education: string | null }>(
      `SELECT age_band, education FROM profiles WHERE user_id = ?`,
      personaUserId
    );
    assert.ok(before, "演示人设应有画像");

    runBiasCheck(personaUserId);

    const after = one<{ age_band: string | null; education: string | null }>(
      `SELECT age_band, education FROM profiles WHERE user_id = ?`,
      personaUserId
    );
    assert.equal(after?.age_band, before.age_band, "自检后年龄区间应被回滚");
    assert.equal(after?.education, before.education, "自检后教育信息应被回滚");
  });
});
