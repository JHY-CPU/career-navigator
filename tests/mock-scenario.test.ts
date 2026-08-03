/**
 * 降级模式场景对手
 *
 * 核心要求：不能问用户已经交代过的事。
 * 原来是固定文案，出现过「用户给了绝对时间和时区、对手还在问按哪个时区算」
 * 这种自相矛盾，演示时很扎眼。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { analyzeCoverage, buildOpponentReply } from "../src/lib/llm/mock-scenario";

const REMOTE_FULL =
  "Alex 早。支付接口联调需要你配好测试环境的回调地址。" +
  "最晚北京时间 3 月 12 日 18:00 前完成，对应你柏林时间 11:00。" +
  "接口文档在共享盘 /specs/payment-callback.md。" +
  "完成标准是我能用测试卡跑通一笔支付并收到回调。" +
  "之所以卡这个时间，是 3 月 13 日上午有对外演示。";

const REMOTE_VAGUE =
  "Alex，麻烦你今天下班前把支付接口的回调地址配一下，文档我发你了，尽快啊。";

describe("覆盖度分析", () => {
  test("信息完整时四项全覆盖", () => {
    const c = analyzeCoverage("remote_async", REMOTE_FULL);
    assert.equal(c.total, 4);
    assert.equal(c.missing.length, 0, `仍缺：${c.missing.map((m) => m.label)}`);
  });

  test("含糊表述四项全缺", () => {
    const c = analyzeCoverage("remote_async", REMOTE_VAGUE);
    assert.equal(c.covered.length, 0);
    assert.equal(c.missing.length, 4);
  });

  test("只给绝对时间时只有时区那项算覆盖", () => {
    const c = analyzeCoverage(
      "remote_async",
      "请在北京时间 3 月 12 日 18:00 前完成配置"
    );
    assert.ok(c.covered.includes("绝对时间与时区"));
    assert.ok(c.missing.some((m) => m.key === "channel"), "渠道仍应缺失");
  });

  test("未定义检查点的场景返回空", () => {
    const c = analyzeCoverage("not_a_scenario", "随便说点什么");
    assert.equal(c.total, 0);
  });

  test("AI 辅助办公能识别三处硬伤", () => {
    const answer =
      "这份报告不能直接用。新流程只在 iOS 端灰度了 5% 的用户，样本量太小；" +
      "灰度期覆盖了大促，两组用户渠道来源不同，是明显的混杂因素；" +
      "两个留存数字也没说明时间窗口口径。建议扩到 20% 并避开大促再跑两周。";
    const c = analyzeCoverage("ai_assisted", answer);
    assert.equal(c.missing.length, 0, `仍缺：${c.missing.map((m) => m.label)}`);
  });

  test("只表达怀疑不指出问题时全部缺失", () => {
    const c = analyzeCoverage("ai_assisted", "我觉得这个结论好像不太对，感觉有问题。");
    assert.ok(c.covered.length === 0, "含糊质疑不应算覆盖");
  });

  test("面试场景识别含糊表述", () => {
    const vague = analyzeCoverage("interview", "我负责了整个项目，参与了核心模块开发。");
    assert.ok(
      vague.missing.some((m) => m.key === "measurable_result"),
      "没有量化结果应被标为缺失"
    );

    const solid = analyzeCoverage(
      "interview",
      "我写了缓存层那部分。当时考虑过直接加 Redis，但因为运维成本放弃了，" +
        "改用进程内 LRU。上线后 P99 从 800ms 降到 120ms。现在回头看，" +
        "容量上限设得太死是个不足。"
    );
    assert.equal(solid.missing.length, 0, `仍缺：${solid.missing.map((m) => m.label)}`);
  });
});

describe("对手回复生成", () => {
  test("不追问用户已经说清的事", () => {
    const reply = buildOpponentReply("remote_async", REMOTE_FULL, 0, false);
    assert.ok(!reply.includes("按哪个时区"), "用户已给时区，不该再问");
    assert.ok(!reply.includes("发在哪个渠道"), "用户已给渠道，不该再问");
  });

  test("追问用户确实没说的事", () => {
    const reply = buildOpponentReply("remote_async", REMOTE_VAGUE, 0, false);
    assert.ok(reply.includes("时区"), "含糊表述应被追问时区");
  });

  test("第一轮可以问两个点，后续收敛为一个", () => {
    const first = buildOpponentReply("remote_async", REMOTE_VAGUE, 0, false);
    const later = buildOpponentReply("remote_async", REMOTE_VAGUE, 2, false);
    assert.ok(first.includes("另外"), "第一轮可并问两点");
    assert.ok(!later.includes("另外"), "后续轮次不应连问，否则显得机械");
  });

  test("最后一轮收尾，不再提新问题", () => {
    const reply = buildOpponentReply("remote_async", REMOTE_FULL, 3, true);
    assert.ok(!reply.includes("？"), `收尾不应带问号：${reply}`);
  });

  test("最后一轮态度随覆盖度变化", () => {
    const good = buildOpponentReply("remote_async", REMOTE_FULL, 3, true);
    const bad = buildOpponentReply("remote_async", REMOTE_VAGUE, 3, true);
    assert.notEqual(good, bad, "信息完整与含糊的收尾不应相同");
    assert.ok(/没问题|按这个来/.test(good), "信息完整应给正面收尾");
    assert.ok(/没搞明白|没底/.test(bad), "信息不足应表达保留");
  });

  test("所有回复都标注降级模式", () => {
    // 不能让用户以为这是真实模型的输出
    for (const [key, text] of [
      ["remote_async", REMOTE_VAGUE],
      ["ai_assisted", "我觉得不太对"],
      ["cross_role", "做不了"],
      ["interview", "我负责了这个项目"],
    ] as const) {
      for (const isLast of [false, true]) {
        const r = buildOpponentReply(key, text, 0, isLast);
        assert.ok(r.includes("降级模式"), `${key}/${isLast} 缺少降级标注`);
      }
    }
  });

  test("未知场景不抛错且给中性回应", () => {
    const r = buildOpponentReply("unknown_scenario", "随便说点", 0, false);
    assert.ok(r.length > 5);
    assert.ok(r.includes("降级模式"));
  });

  test("空输入不抛错", () => {
    for (const isLast of [false, true]) {
      const r = buildOpponentReply("remote_async", "", 0, isLast);
      assert.ok(r.length > 5);
    }
  });

  test("四个场景都有检查点定义", () => {
    for (const key of ["remote_async", "ai_assisted", "cross_role", "interview"]) {
      const c = analyzeCoverage(key, "");
      assert.ok(c.total >= 4, `${key} 检查点不足：${c.total}`);
    }
  });
});
