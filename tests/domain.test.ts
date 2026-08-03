/**
 * 画像完整度、兴趣测评、难度自适应、Mock 意图
 *
 * 难度自适应的阈值必须与周计划生成器共用同一份定义，
 * 否则复盘告诉用户「下周降载 30%」而实际排出来没降。
 * 这里连带验证两边引用的是同一个常量。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  computeCompleteness,
  completenessBreakdown,
  nextBestAction,
  STAGE_LABELS,
  type ProfileFields,
} from "../src/lib/domain/onboarding";
import {
  scoreRiasec,
  riasecCode,
  topRiasec,
  RIASEC_QUESTIONS,
  RIASEC_KEYS,
} from "../src/lib/domain/riasec";
import { computeAdjustment, type WeekStats } from "../src/lib/domain/review";
import { ADAPT_THRESHOLDS, mondayOf, toLocalDate } from "../src/lib/domain/pacing";
import { detectIntent } from "../src/lib/llm/mock";

const emptyProfile: ProfileFields = {
  stage: null,
  city: null,
  education: null,
  experience: null,
  interests: null,
  constraints: null,
  target_role_id: null,
  skillCount: 0,
};

describe("画像完整度", () => {
  test("空画像为 0，全填为 1", () => {
    assert.equal(computeCompleteness(emptyProfile), 0);
    const full: ProfileFields = {
      stage: "junior",
      city: "杭州",
      education: { degree: "本科" },
      experience: [{ role: "前端" }],
      interests: { i: 70 },
      constraints: { weekly_hours: 10 },
      target_role_id: "role_ai_app",
      skillCount: 8,
    };
    assert.equal(computeCompleteness(full), 1);
  });

  test("目标岗位权重最高", () => {
    // 没有目标就没有基准线，雷达图差距和匹配度都算不了
    const items = completenessBreakdown(emptyProfile);
    const target = items.find((i) => i.key === "target_role")!;
    const others = items.filter((i) => i.key !== "target_role");
    assert.ok(
      others.every((o) => o.weight <= target.weight),
      "目标岗位应是权重最高项"
    );
  });

  test("技能自评不足 5 项不算已填", () => {
    const four = { ...emptyProfile, skillCount: 4 };
    const five = { ...emptyProfile, skillCount: 5 };
    const get = (f: ProfileFields) =>
      completenessBreakdown(f).find((i) => i.key === "skills")!.filled;
    assert.equal(get(four), false, "4 项不够，差距计算没意义");
    assert.equal(get(five), true);
  });

  test("下一步推荐未填项里权重最高的", () => {
    const next = nextBestAction(emptyProfile);
    assert.equal(next?.key, "target_role");
    // 填了目标后应转向权重次高的技能自评
    const withTarget = { ...emptyProfile, target_role_id: "role_ai_app" };
    assert.equal(nextBestAction(withTarget)?.key, "skills");
  });

  test("全填后没有下一步", () => {
    const full: ProfileFields = {
      stage: "junior",
      city: "杭州",
      education: { degree: "本科" },
      experience: [{ role: "x" }],
      interests: { i: 1 },
      constraints: { weekly_hours: 8 },
      target_role_id: "r",
      skillCount: 6,
    };
    assert.equal(nextBestAction(full), null);
  });

  test("每一项都说明了补齐的收益", () => {
    // 完整度不只给数字，要让用户知道补这个能换来什么
    for (const item of completenessBreakdown(emptyProfile)) {
      assert.ok(item.payoff.length > 8, `${item.key} 缺少收益说明`);
      assert.ok(item.label.length > 0);
    }
  });

  test("空数组与空对象不算已填", () => {
    const f = { ...emptyProfile, experience: [], education: {} };
    const items = completenessBreakdown(f);
    assert.equal(items.find((i) => i.key === "experience")!.filled, false);
    assert.equal(items.find((i) => i.key === "education")!.filled, false);
  });

  test("每个职业阶段都有中文标签", () => {
    for (const k of ["student", "fresh_grad", "junior", "mid", "senior", "transition"]) {
      assert.ok(STAGE_LABELS[k as keyof typeof STAGE_LABELS], `缺少标签：${k}`);
    }
  });
});

describe("霍兰德兴趣测评", () => {
  test("12 题覆盖 6 个维度，每维 2 题", () => {
    assert.equal(RIASEC_QUESTIONS.length, 12);
    for (const dim of RIASEC_KEYS) {
      const n = RIASEC_QUESTIONS.filter((q) => q.dim === dim).length;
      assert.equal(n, 2, `${dim} 应有 2 题，实际 ${n}`);
    }
  });

  test("全选最低分得 0，全选最高分得 100", () => {
    const lowest = Object.fromEntries(RIASEC_QUESTIONS.map((q) => [q.id, 1]));
    const highest = Object.fromEntries(RIASEC_QUESTIONS.map((q) => [q.id, 5]));
    for (const dim of RIASEC_KEYS) {
      assert.equal(scoreRiasec(lowest)[dim], 0);
      assert.equal(scoreRiasec(highest)[dim], 100);
    }
  });

  test("未作答的维度给中位值 50 而不是 0", () => {
    // 塌陷到 0 会让图形看起来像残废，造成误读
    const partial = { q1: 5, q7: 5 }; // 只答了 i 维的两题
    const s = scoreRiasec(partial);
    assert.equal(s.i, 100);
    assert.equal(s.r, 50, "未作答应为中位值");
    assert.equal(s.a, 50);
  });

  test("越界作答被忽略", () => {
    const s = scoreRiasec({ q1: 99, q7: 0 });
    assert.equal(s.i, 50, "两题都无效，退回中位值");
  });

  test("霍兰德代码取前三高维度", () => {
    const s = scoreRiasec(
      Object.fromEntries(
        RIASEC_QUESTIONS.map((q) => [q.id, q.dim === "i" ? 5 : q.dim === "s" ? 4 : 1])
      )
    );
    const top = topRiasec(s);
    assert.equal(top.length, 3);
    assert.equal(top[0], "i");
    assert.equal(top[1], "s");
    assert.equal(riasecCode(s).length, 3);
  });

  test("空作答不抛错", () => {
    const s = scoreRiasec({});
    assert.equal(Object.keys(s).length, 6);
    assert.ok(RIASEC_KEYS.every((k) => s[k] === 50));
  });
});

describe("难度自适应", () => {
  const base: WeekStats = {
    weekStart: "2026-08-03",
    weekEnd: "2026-08-10",
    tasksTotal: 6,
    tasksDone: 3,
    completion: 0.5,
    estHours: 10,
    actualHours: 10,
    checkinDays: 5,
    checkinMinutes: 300,
    scenarioRuns: 1,
    unitsCompleted: 2,
    moodCounts: {},
  };

  test("完成率过低触发降载，系数与共享阈值一致", () => {
    const r = computeAdjustment({ ...base, tasksDone: 1, completion: 0.17 });
    assert.equal(r.kind, "load_down");
    assert.equal(
      r.capacityFactor,
      ADAPT_THRESHOLDS.downFactor,
      "系数必须来自共享常量，否则复盘说的和周计划做的不一致"
    );
    assert.match(r.reason, /打击信心|稳定完成/);
  });

  test("完成率很高触发加码", () => {
    const r = computeAdjustment({ ...base, tasksDone: 6, completion: 1 });
    assert.equal(r.kind, "load_up");
    assert.equal(r.capacityFactor, ADAPT_THRESHOLDS.upFactor);
  });

  test("样本不足时不调整", () => {
    // 只排了 2 个任务就判断节奏，结论不可靠
    const r = computeAdjustment({ ...base, tasksTotal: 2, tasksDone: 0, completion: 0 });
    assert.equal(r.kind, "keep");
    assert.equal(r.capacityFactor, 1);
    assert.match(r.reason, /样本/);
  });

  test("阈值边界：恰好等于低完成率阈值时不降载", () => {
    const at = computeAdjustment({ ...base, completion: ADAPT_THRESHOLDS.lowCompletion });
    assert.notEqual(at.kind, "load_down", "阈值是「低于」而非「不高于」");
    const below = computeAdjustment({
      ...base,
      completion: ADAPT_THRESHOLDS.lowCompletion - 0.01,
    });
    assert.equal(below.kind, "load_down");
  });

  test("工时严重超预估时提示上调预估", () => {
    const r = computeAdjustment({
      ...base,
      completion: 0.7,
      tasksDone: 4,
      estHours: 10,
      actualHours: 18,
    });
    assert.equal(r.kind, "estimate_up");
    assert.equal(r.capacityFactor, 1, "调预估不等于调负荷");
  });

  test("任何情况下都给出可读的原因", () => {
    for (const c of [0, 0.3, 0.5, 0.7, 0.95, 1]) {
      const r = computeAdjustment({ ...base, completion: c });
      assert.ok(r.reason.length > 10, `完成率 ${c} 缺少原因说明`);
      assert.ok(r.label.length > 0);
    }
  });
});

describe("周起始日 mondayOf", () => {
  /**
   * 一律用本地时间构造器，不用 ISO 字符串。
   * new Date("2026-08-09T23:00:00Z") 在东八区是 8 月 10 日周一，
   * 属于下一周——用 UTC 字面量写测试，断言的其实是时区偏移，
   * 而不是「周日归到本周一」这个业务规则。
   */
  test("周一到周日都归到同一个周一", () => {
    // 2026-08-03 是周一，08-09 是周日
    const mondays = [3, 5, 9].map((d) =>
      mondayOf(new Date(2026, 7, d, 10, 0, 0))
    );
    assert.equal(new Set(mondays).size, 1, `应同属一周：${mondays.join(", ")}`);
    assert.equal(mondays[0], "2026-08-03");
  });

  test("周日归到本周一而不是下周一", () => {
    // 最容易写错的边界：getDay() 周日返回 0
    assert.equal(mondayOf(new Date(2026, 7, 9, 10, 0, 0)), "2026-08-03");
  });

  test("凌晨与深夜都不跨日", () => {
    // 这是当初的真 bug：本地 08:00 前 toISOString() 会退回前一天，
    // 早起打卡的用户整周边界全错
    assert.equal(mondayOf(new Date(2026, 7, 5, 0, 30, 0)), "2026-08-03");
    assert.equal(mondayOf(new Date(2026, 7, 5, 7, 0, 0)), "2026-08-03");
    assert.equal(mondayOf(new Date(2026, 7, 5, 23, 59, 0)), "2026-08-03");
  });

  test("跨月与跨年边界", () => {
    // 2026-01-01 是周四，所在周的周一是 2025-12-29
    assert.equal(mondayOf(new Date(2026, 0, 1, 9, 0, 0)), "2025-12-29");
    // 2026-09-01 是周二，所在周的周一是 2026-08-31
    assert.equal(mondayOf(new Date(2026, 8, 1, 9, 0, 0)), "2026-08-31");
  });

  test("返回 YYYY-MM-DD 格式且月日补零", () => {
    assert.match(mondayOf(new Date(2026, 7, 5, 9, 0, 0)), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(mondayOf(new Date(2026, 0, 8, 9, 0, 0)), "2026-01-05");
  });
});

describe("本地日期格式化 toLocalDate", () => {
  test("凌晨不退回前一天", () => {
    // 东八区 00:30 用 toISOString() 会得到前一天，这是被修掉的 bug
    assert.equal(toLocalDate(new Date(2026, 7, 5, 0, 30, 0)), "2026-08-05");
    assert.equal(toLocalDate(new Date(2026, 7, 5, 7, 59, 0)), "2026-08-05");
  });

  test("深夜不进到后一天", () => {
    assert.equal(toLocalDate(new Date(2026, 7, 5, 23, 59, 0)), "2026-08-05");
  });

  test("月日补零", () => {
    assert.equal(toLocalDate(new Date(2026, 0, 3, 12, 0, 0)), "2026-01-03");
  });
});

describe("Mock 意图判定", () => {
  test("显式声明优先于关键词嗅探", () => {
    // 「AI 辅助办公」场景的背景里有「明天复盘会」，
    // `复盘` 曾经把它误判成评分请求，导致对手角色返回一段评分文案
    const msgs = [
      { role: "system" as const, content: "你在扮演产品负责人" },
      { role: "user" as const, content: "明天复盘会就按这个讲吧" },
    ];
    assert.equal(detectIntent(msgs, "scenario_turn"), "scenario_turn");
  });

  test("未声明时退回关键词嗅探", () => {
    const msgs = [{ role: "user" as const, content: "请给这次训练打分并生成反馈报告" }];
    assert.equal(detectIntent(msgs), "scenario_score");
  });

  test("无效的显式意图被忽略，退回嗅探", () => {
    const msgs = [{ role: "user" as const, content: "帮我解析这份简历" }];
    assert.equal(detectIntent(msgs, "not_a_real_intent"), "resume_parse");
  });
});
