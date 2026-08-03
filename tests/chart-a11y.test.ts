/**
 * 图表文字概括
 *
 * 这段文字是读屏用户唯一能拿到的信息，写错了没有任何视觉线索能暴露问题——
 * 图看起来照样是对的。所以必须有测试兜住。
 *
 * 重点验证两件事：
 *   1. 概括里的结论（最高/最低维度、谁在高危区）与数据一致
 *   2. 象限判定与图上红色 markArea 用的是同一组阈值
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  buildRadarSummary,
  buildScatterSummary,
  zoneOf,
  HIGH_RISK_THRESHOLD,
  LOW_IRREPLACEABILITY_THRESHOLD,
  type ScatterPointData,
} from "../src/lib/domain/chart-summary";
import { normalizeRadar } from "../src/lib/domain/dimensions";

describe("雷达图文字概括", () => {
  test("空数据不崩，给出明确说明", () => {
    assert.equal(buildRadarSummary([]), "能力雷达图，暂无数据。");
  });

  test("单组数据：点出最高与最低维度及平均分", () => {
    const summary = buildRadarSummary([
      {
        name: "当前能力",
        data: normalizeRadar({
          hard_skill: 80,
          ai_collab: 20,
          data_literacy: 50,
          communication: 50,
          delivery: 50,
          learning: 50,
          influence: 50,
          irreplaceability: 50,
        }),
      },
    ]);

    assert.match(summary, /八维能力雷达图/);
    assert.match(summary, /当前能力平均 50 分/);
    // 最高 80 应对应专业硬技能，最低 20 对应 AI 协作力
    assert.match(summary, /最高是.*80 分/);
    assert.match(summary, /最低是.*20 分/);
    assert.match(summary, /完整数值见下方数据表/);
  });

  test("两组数据：说出差距数量与差距最大的维度", () => {
    const summary = buildRadarSummary([
      { name: "当前能力", data: normalizeRadar({ hard_skill: 40, ai_collab: 30 }) },
      { name: "岗位要求", data: normalizeRadar({ hard_skill: 70, ai_collab: 80 }) },
    ]);

    assert.match(summary, /对比岗位要求/);
    // ai_collab 差 50，hard_skill 差 30，AI 协作力应排在最前
    const aiIdx = summary.indexOf("AI 协作力差 50 分");
    const hardIdx = summary.indexOf("专业硬技能差 30 分");
    assert.ok(aiIdx > 0, "应提到 AI 协作力差 50 分");
    assert.ok(hardIdx > 0, "应提到专业硬技能差 30 分");
    assert.ok(aiIdx < hardIdx, "差距大的维度要排在前面");
  });

  test("全部达标时明确说达标，不硬凑差距", () => {
    const full = normalizeRadar({
      hard_skill: 90, ai_collab: 90, data_literacy: 90, communication: 90,
      delivery: 90, learning: 90, influence: 90, irreplaceability: 90,
    });
    const low = normalizeRadar({
      hard_skill: 60, ai_collab: 60, data_literacy: 60, communication: 60,
      delivery: 60, learning: 60, influence: 60, irreplaceability: 60,
    });
    const summary = buildRadarSummary([
      { name: "当前能力", data: full },
      { name: "岗位要求", data: low },
    ]);
    assert.match(summary, /所有维度均已达到或超过/);
    assert.doesNotMatch(summary, /存在差距/);
  });
});

describe("散点图象限判定", () => {
  const pt = (aiRisk: number, irr: number): ScatterPointData => ({
    name: "测试岗",
    aiRisk,
    irreplaceability: irr,
    family: "技术",
    demandTrend: 0,
  });

  test("高危：风险高且不可替代性低", () => {
    assert.equal(zoneOf(pt(0.8, 0.2)), "高危");
  });

  test("风险高但不可替代性也高：需主动用 AI 增效", () => {
    assert.equal(zoneOf(pt(0.8, 0.7)), "需主动用 AI 增效");
  });

  test("风险低且不可替代性高：相对安全", () => {
    assert.equal(zoneOf(pt(0.2, 0.7)), "相对安全");
  });

  test("风险低但不可替代性也低：稳定但天花板低", () => {
    assert.equal(zoneOf(pt(0.2, 0.2)), "稳定但天花板低");
  });

  test("边界值按阈值定义归类，不含歧义", () => {
    // 风险恰好等于阈值算高风险（>=），不可替代性恰好等于阈值算不低（<）
    assert.equal(zoneOf(pt(HIGH_RISK_THRESHOLD, 0.2)), "高危");
    assert.equal(
      zoneOf(pt(HIGH_RISK_THRESHOLD, LOW_IRREPLACEABILITY_THRESHOLD)),
      "需主动用 AI 增效"
    );
    assert.equal(
      zoneOf(pt(HIGH_RISK_THRESHOLD - 0.001, LOW_IRREPLACEABILITY_THRESHOLD)),
      "相对安全"
    );
  });

  test("阈值是导出常量，图形 markArea 与文字判定共用同一份", () => {
    // 数值本身也断言一次：改动阈值时这条会失败，提醒同步检查图形区域
    assert.equal(HIGH_RISK_THRESHOLD, 0.55);
    assert.equal(LOW_IRREPLACEABILITY_THRESHOLD, 0.45);
  });
});

describe("散点图文字概括", () => {
  const points: ScatterPointData[] = [
    { name: "内容运营", aiRisk: 0.75, irreplaceability: 0.3, family: "运营", demandTrend: -0.03 },
    { name: "数据分析专员", aiRisk: 0.7, irreplaceability: 0.35, family: "数据", demandTrend: -0.05 },
    { name: "AI 应用工程师", aiRisk: 0.22, irreplaceability: 0.78, family: "技术", demandTrend: 0.38, highlight: true },
    { name: "技术负责人", aiRisk: 0.18, irreplaceability: 0.85, family: "技术", demandTrend: 0.1 },
  ];

  test("空数据不崩", () => {
    assert.equal(buildScatterSummary([]), "岗位风险散点图，暂无数据。");
  });

  test("说明轴含义与岗位总数", () => {
    const s = buildScatterSummary(points);
    assert.match(s, /横轴是 AI 替代风险/);
    assert.match(s, /纵轴是不可替代性/);
    assert.match(s, /共 4 个岗位/);
  });

  test("高亮的目标岗位单独说明，含所处区域", () => {
    const s = buildScatterSummary(points);
    assert.match(s, /你的目标岗位「AI 应用工程师」/);
    assert.match(s, /替代风险 22%/);
    assert.match(s, /不可替代性 78%/);
    assert.match(s, /处于相对安全区域/);
  });

  test("列出高危岗位数量与名称", () => {
    const s = buildScatterSummary(points);
    assert.match(s, /高危区域.*有 2 个/);
    assert.match(s, /内容运营/);
    assert.match(s, /数据分析专员/);
  });

  test("无高危岗位时明确说没有，不留空", () => {
    const safe = points.filter((p) => zoneOf(p) !== "高危");
    const s = buildScatterSummary(safe);
    assert.match(s, /没有岗位落在高危区域/);
  });

  test("高危岗位超过 4 个时截断并加「等」", () => {
    const many: ScatterPointData[] = Array.from({ length: 6 }, (_, i) => ({
      name: `岗位${i}`,
      aiRisk: 0.8,
      irreplaceability: 0.2,
      family: "运营",
      demandTrend: -0.05,
    }));
    const s = buildScatterSummary(many);
    assert.match(s, /有 6 个/);
    assert.match(s, /等。/);
  });

  test("概括里的高危数量与逐点判定一致", () => {
    // 防止概括用一套逻辑、数据表用另一套
    const expected = points.filter((p) => zoneOf(p) === "高危").length;
    const s = buildScatterSummary(points);
    assert.match(s, new RegExp(`有 ${expected} 个`));
  });
});
