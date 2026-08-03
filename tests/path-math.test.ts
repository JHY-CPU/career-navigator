/**
 * 阶段时长与维度计分
 *
 * phaseMonths 曾经有两套实现（生成路径一套、跳过单元后重算一套），
 * 导致跳过一个单元就把 12 个月的阶段压到 3 个月。这些测试固化
 * 统一后的口径，防止再分叉。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { phaseMonths } from "../src/lib/domain/path-generate";
import {
  overallScore,
  normalizeRadar,
  DIMENSION_KEYS,
  DIMENSION_WEIGHTS,
  type DimensionKey,
} from "../src/lib/domain/dimensions";

describe("阶段时长 phaseMonths", () => {
  test("按可投入时间折算工时", () => {
    // 43 小时 ÷ (10 小时/周 × 4.3 周/月) ≈ 1 个月
    assert.equal(phaseMonths(43, 10, null), 1);
    assert.equal(phaseMonths(129, 10, null), 3);
  });

  test("不短于典型转岗耗时的 60%", () => {
    // 工时很少也不能低于下限：能力养成有客观下限，
    // 不是把课刷完就等于胜任岗位
    assert.equal(phaseMonths(4, 40, 20), 12, "20 个月的 60% 是 12");
    assert.equal(phaseMonths(0, 40, 10), 6, "10 个月的 60% 是 6");
  });

  test("不长于典型耗时的 1.5 倍", () => {
    // 工时极多也要有上限，否则排出遥不可及的计划
    assert.equal(phaseMonths(10000, 1, 20), 30, "20 个月的 1.5 倍是 30");
  });

  test("在上下限之间时按工时算", () => {
    // 20 个月典型耗时 → 区间 [12, 30]
    // 645 小时 ÷ 43 = 15 个月，落在区间内
    assert.equal(phaseMonths(645, 10, 20), 15);
  });

  test("跳过一个单元不会让阶段时长塌缩", () => {
    // 这是当初的 bug：12 个月的阶段被压成 3 个月。
    // 现在少了一个单元的工时，仍受 60% 下限保护
    const before = phaseMonths(516, 10, 20); // 12 个月
    const after = phaseMonths(344, 10, 20); // 少 172 小时
    assert.ok(after >= 12, `下限应生效，实际 ${after}`);
    assert.ok(after <= before, "工时减少后时长不应变长");
  });

  test("可投入时间为 0 或负数时不崩溃", () => {
    assert.ok(phaseMonths(100, 0, null) > 0);
    assert.ok(phaseMonths(100, -5, null) > 0);
  });

  test("永远返回至少 1 个月的正整数", () => {
    for (const [h, w, t] of [
      [0, 10, null],
      [0.1, 100, null],
      [1, 1, null],
    ] as Array<[number, number, number | null]>) {
      const m = phaseMonths(h, w, t);
      assert.ok(Number.isInteger(m) && m >= 1, `phaseMonths(${h},${w},${t}) = ${m}`);
    }
  });
});

describe("综合能力分 overallScore", () => {
  const full = normalizeRadar(
    Object.fromEntries(DIMENSION_KEYS.map((k) => [k, 60])) as Partial<
      Record<DimensionKey, number>
    >
  );

  test("全维度均 60 分时综合分为 60", () => {
    assert.equal(overallScore(full), 60);
  });

  test("只按已评估维度计算，未评估的不拉低结果", () => {
    // 这是当初的问题：新用户只评了 3 个维度，
    // 其余按 0 分计入让综合分低得毫无意义
    const partial = normalizeRadar({ hard_skill: 60, ai_collab: 60, delivery: 60 });
    const naive = overallScore(partial); // 未评估的按 0 计
    const fair = overallScore(partial, ["hard_skill", "ai_collab", "delivery"]);
    assert.equal(fair, 60, "只算已评估维度应得 60");
    assert.ok(naive < fair, `未过滤时会被拉低（${naive} < ${fair}）`);
  });

  test("空的已评估列表退回全维度而不是除零", () => {
    assert.equal(overallScore(full, []), 60);
  });

  test("高权重维度对结果影响更大", () => {
    const irrHigh = normalizeRadar({ irreplaceability: 100 });
    const eduHigh = normalizeRadar({ learning: 100 });
    // 不可替代性的权重高于学习迁移
    assert.ok(
      DIMENSION_WEIGHTS.irreplaceability > DIMENSION_WEIGHTS.learning,
      "前提：不可替代性权重更高"
    );
    assert.ok(
      overallScore(irrHigh) > overallScore(eduHigh),
      "同样满分，高权重维度带来的综合分更高"
    );
  });

  test("结果始终在 0-100 之间且为整数", () => {
    const zero = normalizeRadar({});
    const max = normalizeRadar(
      Object.fromEntries(DIMENSION_KEYS.map((k) => [k, 100])) as Partial<
        Record<DimensionKey, number>
      >
    );
    for (const r of [zero, full, max]) {
      const s = overallScore(r);
      assert.ok(Number.isInteger(s) && s >= 0 && s <= 100, `越界：${s}`);
    }
  });
});

describe("雷达图归一化 normalizeRadar", () => {
  test("补齐缺失维度为 0", () => {
    const r = normalizeRadar({ hard_skill: 70 });
    assert.equal(Object.keys(r).length, 8);
    assert.equal(r.hard_skill, 70);
    assert.equal(r.ai_collab, 0);
  });

  test("越界值被夹到 0-100", () => {
    const r = normalizeRadar({ hard_skill: 150, ai_collab: -20 });
    assert.equal(r.hard_skill, 100);
    assert.equal(r.ai_collab, 0);
  });

  test("忽略不认识的维度键", () => {
    const r = normalizeRadar({ hard_skill: 50, not_a_dimension: 99 } as never);
    assert.equal(Object.keys(r).length, 8);
    assert.ok(!("not_a_dimension" in r));
  });
});
