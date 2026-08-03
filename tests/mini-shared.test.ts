/**
 * 小程序共用逻辑
 *
 * 这些代码跑在小程序运行时里，没法用 Web 端的测试基建覆盖，
 * 但它们是纯函数（不碰 my./wx. 任何 API），所以可以在这里直接测。
 * 雷达图绘制用一个假 context 记录调用，验证不抛错且画了该画的东西。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const req = createRequire(import.meta.url);
const radarLib = req("../mini-programs/shared/radar.js") as {
  DIMENSIONS: Array<{ key: string; short: string; color: string }>;
  drawRadar: (ctx: unknown, opts: Record<string, unknown>) => void;
  toRadarList: (
    radar: Record<string, number>,
    benchmark: Record<string, number> | null,
    assessed: string[]
  ) => Array<{
    key: string;
    short: string;
    score: number;
    bar: number | null;
    assessed: boolean;
    gap: number | null;
    scoreText: string;
  }>;
};
const logic = req("../mini-programs/shared/tasks-logic.js") as {
  MOODS: Array<{ key: string; label: string; emoji: string }>;
  MINUTE_OPTIONS: number[];
  buildHeat: (
    recent: Array<{ date: string; minutes: number }>,
    today: string
  ) => Array<{ date: string; minutes: number; style: string }>;
  formatDate: (d: Date) => string;
  parseDate: (s: string) => Date;
  sortTasks: <T>(t: T[]) => T[];
  shapeTasksData: (d: Record<string, unknown>) => Record<string, unknown>;
};

/** 记录绘图调用的假 canvas context */
function fakeCtx() {
  const calls: string[] = [];
  const rec = (name: string) => (...args: unknown[]) => {
    calls.push(`${name}(${args.length})`);
  };
  return {
    calls,
    clearRect: rec("clearRect"),
    beginPath: rec("beginPath"),
    closePath: rec("closePath"),
    moveTo: rec("moveTo"),
    lineTo: rec("lineTo"),
    arc: rec("arc"),
    fill: rec("fill"),
    stroke: rec("stroke"),
    fillText: rec("fillText"),
    setLineDash: rec("setLineDash"),
    scale: rec("scale"),
    set fillStyle(_v: string) {},
    set strokeStyle(_v: string) {},
    set lineWidth(_v: number) {},
    set font(_v: string) {},
    set textAlign(_v: string) {},
    set textBaseline(_v: string) {},
  };
}

const FULL_RADAR = {
  hard_skill: 62,
  ai_collab: 45,
  data_literacy: 40,
  communication: 58,
  delivery: 48,
  learning: 70,
  influence: 25,
  irreplaceability: 42,
};

describe("雷达图维度定义", () => {
  test("八个维度，与 Web 端一致", () => {
    assert.equal(radarLib.DIMENSIONS.length, 8);
    const keys = radarLib.DIMENSIONS.map((d) => d.key);
    for (const k of [
      "hard_skill",
      "ai_collab",
      "data_literacy",
      "communication",
      "delivery",
      "learning",
      "influence",
      "irreplaceability",
    ]) {
      assert.ok(keys.includes(k), `缺少维度：${k}`);
    }
  });

  test("每个维度都有短名与颜色", () => {
    for (const d of radarLib.DIMENSIONS) {
      assert.ok(d.short.length > 0 && d.short.length <= 5, `短名不合适：${d.short}`);
      assert.match(d.color, /^#[0-9a-f]{6}$/i, `颜色格式错：${d.color}`);
    }
  });
});

describe("雷达图绘制", () => {
  test("正常数据能画完且调用了预期的绘图 API", () => {
    const ctx = fakeCtx();
    radarLib.drawRadar(ctx, {
      width: 300,
      height: 300,
      radar: FULL_RADAR,
      benchmark: null,
      assessed: Object.keys(FULL_RADAR),
    });
    assert.ok(ctx.calls.some((c) => c.startsWith("clearRect")), "应先清空画布");
    assert.ok(ctx.calls.filter((c) => c.startsWith("stroke")).length > 8, "应画网格与轴线");
    assert.ok(ctx.calls.some((c) => c.startsWith("fill(")), "数据多边形应填充");
    assert.equal(
      ctx.calls.filter((c) => c.startsWith("fillText")).length,
      16,
      "8 个维度各画名称与分数两行"
    );
  });

  test("有基准时画虚线并复位", () => {
    const ctx = fakeCtx();
    radarLib.drawRadar(ctx, {
      width: 300,
      height: 300,
      radar: FULL_RADAR,
      benchmark: { ...FULL_RADAR, hard_skill: 80 },
      assessed: Object.keys(FULL_RADAR),
    });
    const dashCalls = ctx.calls.filter((c) => c.startsWith("setLineDash"));
    assert.equal(dashCalls.length, 2, "设虚线后必须复位，否则后续线条全变虚线");
  });

  test("空数据不抛错", () => {
    const ctx = fakeCtx();
    radarLib.drawRadar(ctx, { width: 300, height: 300, radar: {} });
    assert.ok(ctx.calls.length > 0);
  });

  test("越界与非法值被夹住，不产生 NaN 坐标", () => {
    const ctx = fakeCtx();
    // 有 NaN 坐标时 canvas 会静默什么都不画，比抛错更难查
    radarLib.drawRadar(ctx, {
      width: 300,
      height: 300,
      radar: { hard_skill: 999, ai_collab: -50, data_literacy: NaN },
    });
    assert.ok(ctx.calls.some((c) => c.startsWith("moveTo")));
  });
});

describe("雷达图列表整形", () => {
  test("未评估维度标出来且不显示分数", () => {
    const list = radarLib.toRadarList(FULL_RADAR, null, ["hard_skill", "ai_collab"]);
    const assessed = list.find((d) => d.key === "hard_skill")!;
    const notAssessed = list.find((d) => d.key === "influence")!;
    assert.equal(assessed.assessed, true);
    assert.equal(assessed.scoreText, "62");
    assert.equal(notAssessed.assessed, false);
    assert.equal(notAssessed.scoreText, "未评估");
  });

  test("assessed 为空时视为全部已评估", () => {
    // 老数据或接口没返回该字段时，不该把所有维度都标成未评估
    const list = radarLib.toRadarList(FULL_RADAR, null, []);
    assert.ok(list.every((d) => d.assessed));
  });

  test("有基准时算差距，已达标为 0", () => {
    const list = radarLib.toRadarList(
      { hard_skill: 62, ai_collab: 80 },
      { hard_skill: 75, ai_collab: 70 },
      []
    );
    assert.equal(list.find((d) => d.key === "hard_skill")!.gap, 13);
    assert.equal(
      list.find((d) => d.key === "ai_collab")!.gap,
      0,
      "超过基准时差距应为 0 而不是负数"
    );
  });

  test("无基准时 bar 与 gap 为 null", () => {
    const list = radarLib.toRadarList(FULL_RADAR, null, []);
    assert.ok(list.every((d) => d.bar === null && d.gap === null));
  });

  test("始终返回八项，缺失维度补 0", () => {
    const list = radarLib.toRadarList({ hard_skill: 50 }, null, []);
    assert.equal(list.length, 8);
    assert.equal(list.find((d) => d.key === "influence")!.score, 0);
  });
});

describe("任务页逻辑", () => {
  test("五种情绪都有标签与图标", () => {
    assert.equal(logic.MOODS.length, 5);
    for (const m of logic.MOODS) {
      assert.ok(m.key && m.label && m.emoji);
    }
  });

  test("打卡时长快捷选项递增且覆盖常见区间", () => {
    const opts = logic.MINUTE_OPTIONS;
    assert.ok(opts.length >= 5);
    for (let i = 1; i < opts.length; i++) {
      assert.ok(opts[i] > opts[i - 1], "应递增");
    }
    assert.ok(opts[0] <= 15 && opts[opts.length - 1] >= 120);
  });

  test("本地日期格式化不受时区影响", () => {
    // 凌晨用 toISOString 会退回前一天，这是 Web 端修过的同一个坑
    assert.equal(logic.formatDate(new Date(2026, 7, 5, 0, 30, 0)), "2026-08-05");
    assert.equal(logic.formatDate(new Date(2026, 7, 5, 23, 59, 0)), "2026-08-05");
    assert.equal(logic.formatDate(new Date(2026, 0, 3, 12, 0, 0)), "2026-01-03");
  });

  test("解析日期字符串得到本地时间", () => {
    const d = logic.parseDate("2026-08-05");
    assert.equal(d.getFullYear(), 2026);
    assert.equal(d.getMonth(), 7);
    assert.equal(d.getDate(), 5, "不能被当成 UTC 解析而偏移一天");
  });

  test("热力条固定 14 格，中间断档补空", () => {
    const heat = logic.buildHeat(
      [
        { date: "2026-08-05", minutes: 60 },
        { date: "2026-08-01", minutes: 30 },
      ],
      "2026-08-05"
    );
    assert.equal(heat.length, 14, "格数必须固定，否则断档时视觉错位");
    assert.equal(heat[13].date, "2026-08-05", "最后一格是今天");
    assert.equal(heat[13].minutes, 60);
    const gap = heat.find((h) => h.date === "2026-08-03")!;
    assert.equal(gap.minutes, 0);
    assert.match(gap.style, /#1a2540/, "无记录应为底色");
  });

  test("投入越多颜色越亮", () => {
    const heat = logic.buildHeat(
      [
        { date: "2026-08-05", minutes: 120 },
        { date: "2026-08-04", minutes: 15 },
      ],
      "2026-08-05"
    );
    const high = heat.find((h) => h.date === "2026-08-05")!;
    const low = heat.find((h) => h.date === "2026-08-04")!;
    const alphaOf = (s: string) => Number(s.match(/,([\d.]+)\)/)![1]);
    assert.ok(alphaOf(high.style) > alphaOf(low.style));
    assert.ok(alphaOf(low.style) >= 0.25, "少量投入也要看得见");
  });

  test("空打卡记录返回全空的 14 格", () => {
    const heat = logic.buildHeat([], "2026-08-05");
    assert.equal(heat.length, 14);
    assert.ok(heat.every((h) => h.minutes === 0));
  });

  test("待办排序：过期最前，今天次之，进行中再次", () => {
    const sorted = logic.sortTasks([
      { id: "d", dueDate: "2026-08-20", status: "todo", isOverdue: false, isToday: false },
      { id: "a", dueDate: "2026-07-01", status: "overdue", isOverdue: true, isToday: false },
      { id: "c", dueDate: "2026-08-10", status: "doing", isOverdue: false, isToday: false },
      { id: "b", dueDate: "2026-08-05", status: "todo", isOverdue: false, isToday: true },
    ]) as Array<{ id: string }>;
    assert.deepEqual(sorted.map((t) => t.id), ["a", "b", "c", "d"]);
  });

  test("同级按截止日期升序", () => {
    const sorted = logic.sortTasks([
      { id: "late", dueDate: "2026-08-20", status: "todo", isOverdue: false, isToday: false },
      { id: "soon", dueDate: "2026-08-06", status: "todo", isOverdue: false, isToday: false },
    ]) as Array<{ id: string }>;
    assert.deepEqual(sorted.map((t) => t.id), ["soon", "late"]);
  });

  test("无截止日期的任务排最后", () => {
    const sorted = logic.sortTasks([
      { id: "none", dueDate: null, status: "todo", isOverdue: false, isToday: false },
      { id: "has", dueDate: "2026-08-20", status: "todo", isOverdue: false, isToday: false },
    ]) as Array<{ id: string }>;
    assert.deepEqual(sorted.map((t) => t.id), ["has", "none"]);
  });

  test("整形接口返回缺字段时给出安全默认值", () => {
    // 接口异常或旧版本返回不全时不能让页面白屏
    const shaped = logic.shapeTasksData({ today: "2026-08-05" });
    assert.deepEqual(shaped.tasks, []);
    assert.deepEqual(shaped.doneThisWeek, []);
    assert.equal((shaped.checkin as { streak: number }).streak, 0);
    assert.equal((shaped.heat as unknown[]).length, 14);
  });
});
