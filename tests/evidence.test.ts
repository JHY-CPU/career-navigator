/**
 * 成长证据链
 *
 * 重点测两个设计约束：
 *   1. 证据不改雷达图分数（自评与实证是两件事）
 *   2. 笼统词检测不依赖模型，降级模式下也必须报出来
 */
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { ensureDb } from "../src/lib/db/migrate";
import { run, one, newId, nowIso } from "../src/lib/db/query";
import { seedAll } from "../src/lib/seed";
import {
  createEvidence,
  updateEvidence,
  deleteEvidence,
  listEvidence,
  evidenceByDimension,
  evidenceStats,
  evidenceQuality,
  EVIDENCE_KINDS,
} from "../src/lib/domain/evidence";
import { detectVagueSpots } from "../src/lib/domain/evidence-probe";
import { currentRadarDetailed } from "../src/lib/domain/profile";
import { saveProfilePatch } from "../src/lib/domain/profile-write";
import { setConsent } from "../src/lib/privacy/consent";

const USER = "u_evidence";
const OTHER = "u_evidence_other";

before(() => {
  assert.equal(
    process.env.DATABASE_PATH,
    ":memory:",
    "必须跑在内存库上，请用 npm test 启动"
  );
  ensureDb();
  seedAll();
  const ts = nowIso();

  for (const [id, email] of [
    [USER, "ev@example.com"],
    [OTHER, "ev2@example.com"],
  ]) {
    run(
      `INSERT OR IGNORE INTO users
        (id, email, display_name, password_hash, is_demo, companion_persona,
         created_at, updated_at)
       VALUES (?,?,?,NULL,0,'coach',?,?)`,
      id,
      email,
      "证据测试",
      ts,
      ts
    );
    run(
      `INSERT OR IGNORE INTO profiles (user_id, completeness, created_at, updated_at)
       VALUES (?,0,?,?)`,
      id,
      ts,
      ts
    );
    setConsent(id, "profile", true);
  }

  // 给 USER 一个自评，用于验证证据不影响分数
  saveProfilePatch(USER, { skills: [["sk_rag", 70]] });
});

describe("证据录入与关联", () => {
  test("创建后能读回，字段完整", () => {
    const id = createEvidence(USER, {
      title: "做了一个 RAG 问答",
      kind: "project",
      artifact: "用 Node 写了切分与检索，接入 200 篇文档，同事能直接提问拿到带出处的答案",
      artifactUrl: "https://example.com/repo",
      judgment: "评估过关键词检索但召回率太低，最后选向量检索加重排，代价是要维护索引",
      setback: "固定字数切分把表格切散了，改成按标题切才正常",
      outcome: "准确率从 41% 提到 78%",
      strength: 4,
      happenedAt: "2026-06-20",
      skillIds: ["sk_rag", "sk_node"],
    });

    const items = listEvidence(USER);
    const e = items.find((x) => x.id === id)!;
    assert.ok(e, "应能读回");
    assert.equal(e.kindLabel, EVIDENCE_KINDS.project.label);
    assert.equal(e.skills.length, 2);
    assert.equal(e.completeness, 1, "六项都填了应为 100%");
    assert.deepEqual(e.missingParts, []);
  });

  test("技能重复传入会去重", () => {
    const id = createEvidence(USER, {
      title: "去重测试",
      kind: "fix",
      artifact: "这是一段足够长的产出物描述用于通过校验",
      skillIds: ["sk_rag", "sk_rag", "sk_rag"],
    });
    const e = listEvidence(USER).find((x) => x.id === id)!;
    assert.equal(e.skills.length, 1, "同一技能不应重复关联");
  });

  test("不存在的技能被拒绝", () => {
    assert.throws(
      () =>
        createEvidence(USER, {
          title: "非法技能",
          kind: "fix",
          artifact: "这是一段足够长的产出物描述用于通过校验",
          skillIds: ["sk_not_real"],
        }),
      /不存在/
    );
  });

  test("不能关联别人的任务", () => {
    // 越权把他人的任务挂到自己的证据上
    const ts = nowIso();
    const otherTask = newId("t");
    run(
      `INSERT INTO tasks
        (id, user_id, unit_id, title, est_hours, difficulty, status,
         created_at, updated_at)
       VALUES (?,?,NULL,'别人的任务',2,2,'done',?,?)`,
      otherTask,
      OTHER,
      ts,
      ts
    );

    assert.throws(
      () =>
        createEvidence(USER, {
          title: "越权关联",
          kind: "project",
          artifact: "这是一段足够长的产出物描述用于通过校验",
          links: [{ targetType: "task", targetId: otherTask }],
        }),
      /无权访问/
    );
  });

  test("修改与删除只能操作自己的证据", () => {
    const id = createEvidence(OTHER, {
      title: "别人的证据",
      kind: "project",
      artifact: "这是一段足够长的产出物描述用于通过校验",
    });
    assert.throws(() => updateEvidence(USER, id, { title: "改掉" }), /无权访问/);
    assert.throws(() => deleteEvidence(USER, id), /无权访问/);
  });

  test("技能更新是整体替换语义", () => {
    const id = createEvidence(USER, {
      title: "替换语义",
      kind: "project",
      artifact: "这是一段足够长的产出物描述用于通过校验",
      skillIds: ["sk_rag", "sk_node"],
    });
    updateEvidence(USER, id, { skillIds: ["sk_sql"] });
    const e = listEvidence(USER).find((x) => x.id === id)!;
    assert.deepEqual(
      e.skills.map((s) => s.id),
      ["sk_sql"],
      "前端传的是最终状态，应整体替换而非追加"
    );
  });
});

describe("完整度评估", () => {
  test("六项齐全为 100%，缺项逐条列出", () => {
    const full = evidenceQuality({
      artifact: "这是一段足够长的产出物描述内容用于通过长度校验",
      judgment: "这是一段足够长的取舍判断说明内容用于通过长度校验",
      outcome: "提升 30%",
      setback: "踩过坑",
      artifactUrl: "https://x.com",
      skillCount: 2,
    });
    assert.equal(full.completeness, 1);
    assert.deepEqual(full.missing, []);

    const bare = evidenceQuality({
      artifact: "太短",
      judgment: null,
      outcome: null,
      setback: null,
      artifactUrl: null,
      skillCount: 0,
    });
    assert.equal(bare.completeness, 0);
    assert.equal(bare.missing.length, 6);
    assert.ok(
      bare.missing.some((m) => m.includes("取舍判断")),
      "缺判断这一项要单独点出来，它最能体现水平"
    );
  });
});

describe("证据不改变雷达图分数", () => {
  test("写入大量证据后自评分不变", () => {
    // 自评是「我认为我会」，证据是「我能证明我做过」。
    // 把证据折算成分数会让人误以为写得多就等于能力强。
    const before = currentRadarDetailed(USER).radar;

    for (let i = 0; i < 5; i++) {
      createEvidence(USER, {
        title: `批量证据 ${i}`,
        kind: "project",
        artifact: "这是一段足够长的产出物描述内容用于通过长度校验",
        judgment: "这是一段足够长的取舍判断说明内容用于通过长度校验",
        outcome: "有结果",
        setback: "有坑",
        artifactUrl: "https://x.com",
        strength: 5,
        skillIds: ["sk_rag"],
      });
    }

    const after = currentRadarDetailed(USER).radar;
    assert.deepEqual(after, before, "证据不应影响任何维度的分数");
  });
});

describe("自评与证据的落差提示", () => {
  test("自评有分但无证据的维度会被标出", () => {
    // sk_write 属于 influence 维度（不是 communication，查过 seed 确认）。
    // 给它打高分但不挂任何证据，落差提示应触发。
    saveProfilePatch(USER, { skills: [["sk_write", 80]] });
    const dims = evidenceByDimension(USER);
    const infl = dims.find((d) => d.dimension === "influence")!;
    assert.ok(infl.assessed, "前提：该维度已自评");
    assert.equal(infl.evidenceCount, 0, "前提：该维度还没有证据");
    assert.ok(
      infl.gapWarning && infl.gapWarning.includes("撑不住"),
      `应给出落差提示，实际：${infl.gapWarning}`
    );
  });

  test("有充足证据的维度不再提示", () => {
    const dims = evidenceByDimension(USER);
    const ai = dims.find((d) => d.dimension === "ai_collab")!;
    assert.ok(ai.evidenceCount >= 2, `前提：该维度有多条证据，实际 ${ai.evidenceCount}`);
    assert.equal(ai.gapWarning, null);
  });

  test("未自评的维度不提示（没打分就不存在落差）", () => {
    const dims = evidenceByDimension(USER);
    for (const d of dims) {
      if (!d.assessed) {
        assert.equal(d.gapWarning, null, `${d.label} 未自评却给了提示`);
      }
    }
  });

  test("同一条证据关联同维度多个技能时不重复计数", () => {
    const id = createEvidence(USER, {
      title: "跨技能同维度",
      kind: "project",
      artifact: "这是一段足够长的产出物描述内容用于通过长度校验",
      // sk_rag 与 sk_agent 都属 ai_collab
      skillIds: ["sk_rag", "sk_agent"],
    });
    const dims = evidenceByDimension(USER);
    const ai = dims.find((d) => d.dimension === "ai_collab")!;
    const appearances = ai.topEvidence.filter((e) => e.id === id).length;
    assert.ok(appearances <= 1, "同一条证据在一个维度里只应出现一次");
  });
});

describe("笼统词检测不依赖模型", () => {
  test("常见无法验证的表述都能被抓出", () => {
    // 降级模式下模型兜底返回空数组，本地检测必须仍然生效——
    // 原来这段只写在兜底分支里，降级时一个都报不出来
    const spots = detectVagueSpots(
      "我负责了后台系统的优化，参与了架构设计，提升了性能，熟悉相关技术栈"
    );
    const quotes = spots.map((s) => s.quote);
    for (const w of ["负责了", "参与了", "优化", "提升了", "熟悉"]) {
      assert.ok(
        quotes.some((q) => q.includes(w.replace("了", ""))),
        `应检出「${w}」，实际：${quotes.join("、")}`
      );
    }
  });

  test("具体的描述不会误报", () => {
    const spots = detectVagueSpots(
      "我写了文档切分模块，把准确率从 41% 提到 78%，代码在 github 上"
    );
    assert.equal(spots.length, 0, `不应误报，实际：${JSON.stringify(spots)}`);
  });

  test("每条都附了为什么撑不住追问", () => {
    for (const s of detectVagueSpots("我负责了这个项目")) {
      assert.ok(s.issue.length > 8, "要说明为什么，不能只说有问题");
    }
  });
});

describe("统计与概览", () => {
  test("统计口径正确", () => {
    const stats = evidenceStats(USER);
    const items = listEvidence(USER);
    assert.equal(stats.total, items.length);
    assert.ok(stats.dimensionsCovered > 0);
    assert.equal(stats.dimensionsTotal, 8);
    assert.ok(stats.strongest.length > 0 && stats.strongest.length <= 5);
    assert.ok(
      stats.avgCompleteness >= 0 && stats.avgCompleteness <= 1,
      "完整度应在 0-1 之间"
    );
  });

  test("删除后统计同步下降", () => {
    const before = evidenceStats(USER).total;
    const id = listEvidence(USER)[0].id;
    deleteEvidence(USER, id);
    assert.equal(evidenceStats(USER).total, before - 1);
  });

  test("删除证据会连带清掉技能关联", () => {
    const id = createEvidence(USER, {
      title: "级联删除测试",
      kind: "project",
      artifact: "这是一段足够长的产出物描述内容用于通过长度校验",
      skillIds: ["sk_sql"],
    });
    deleteEvidence(USER, id);
    const left = one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM evidence_skills WHERE evidence_id = ?`,
      id
    )?.c;
    assert.equal(left, 0, "外键 CASCADE 应清掉关联行");
  });
});
