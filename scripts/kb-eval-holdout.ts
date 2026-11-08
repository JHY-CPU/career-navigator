/**
 * 知识库留出集（holdout）验证：npm run kb:holdout
 *
 * 为什么单独有这个脚本
 * ────────────────────
 * `kb:eval` 的 25 道自测题里，5 道「同义改写题」的问法与文档中预埋的表述高度接近，
 * 等于用训练集当测试集，命中率会偏乐观（实测 Top3 = 25/25）。
 * 这个数字不能直接对外说成「用户随便问都能召回」。
 *
 * 本脚本用的是**刻意不含任何文档术语**的白话问法，且题目写完后不回改文档
 * ——文档侧不动一个字，只测「用户真的这么问时，能不能找到该找的那篇」。
 * 这才接近外部的真实表现。
 *
 * 判据比自测集更严：
 *   自测集还检查「文档里是否含期望关键词」，本脚本只看**文档命中性**
 *   （Top1 / Top3 是否召回到正确答案所在文档），不看关键词。
 *   因为冷启动题本就不该预设「答案必须是哪几个词」。
 *
 * 为什么要算位次
 * ──────────────
 * 只报「没进 Top3」，会把两类性质完全不同的失败混成一件：
 *   · 排序失败：期望文档被召回了，但排在 4 / 8 / 15 位——调排序、补同义表述可能救回；
 *   · 零召回：期望文档与问题零词面重合，BM25 打 0 分，连候选集都进不去——
 *     这不是排序问题，是词面匹配机制对口语提问的结构性失效，只能靠向量检索解决。
 * 所以本脚本按**全库排序**取结果（topK = 文档总数），记录期望文档实际名次，
 * 并把两类失败分别计数。Top1 / Top3 的判定仍只看前 3 名。
 *
 * 产物：
 *   kb-export/holdout-report.md   逐题明细 + 位次 + 失败分类
 *                                （目录不存在会自动创建，不依赖 kb:export 先跑过）
 *
 * 用法：
 *   npm run kb:holdout
 *   DATABASE_PATH=:memory: npx tsx scripts/kb-eval-holdout.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureDb } from "../src/lib/db/migrate";
import { seedAll } from "../src/lib/seed";
import { buildKbDocs } from "../src/lib/platform/kb-export";
import { buildRetrievers, type RetrievalDoc } from "../src/lib/platform/kb-retrieval";

interface HoldoutCase {
  /** 用户的真实问法：白话、口语、不含文档术语 */
  question: string;
  /** 正确答案所在的文档（含多篇时任一命中即算对） */
  expectDocs: string[];
  /** 这题在测什么，方便失败时定位 */
  note: string;
}

/** 单题结果 */
interface CaseResult {
  index: number;
  question: string;
  expectDocs: string[];
  note: string;
  /** Top3（可能不足 3 条） */
  top3: string[];
  /** 期望文档的实际名次（1 起）；0 表示全库排序里未出现 = 零召回 */
  rank: number;
  hit1: boolean;
  hit3: boolean;
}

const CASES: HoldoutCase[] = [
  {
    question: "我写前端两年了，想再往上走一步，现在到底差在什么地方",
    expectDocs: ["roles/role_fe_mid.md"],
    note: "不说「能力差距」「达标线」，用「差在什么地方」",
  },
  {
    question: "我这行会不会过几年就被机器抢了饭碗",
    expectDocs: ["dimensions/irreplaceability.md"],
    note: "不说「AI 替代风险」「不可替代性」，用「抢饭碗」",
  },
  {
    question: "学的东西过几年就不值钱了，这事有没有什么规律可循",
    expectDocs: ["methodology/skill-decay.md"],
    note: "不说「技能半衰期」「保值」，用「不值钱」",
  },
  {
    question: "想换个方向，一般要熬多久才算真正站稳",
    expectDocs: ["methodology/path-generation.md", "roles/role_ai_pm.md"],
    note: "不说「转型典型耗时」「阶段时长」，用「熬多久」",
  },
  {
    question: "公司让我带团队了，我心里没底，该先补哪几样",
    expectDocs: ["roles/role_tech_lead.md"],
    note: "不说「技术负责人」「领导力维度」，用「带团队、没底」",
  },
  {
    question: "我不是技术的，怎么才能跟开发把话说清楚",
    expectDocs: ["dimensions/communication.md"],
    note: "不说「跨职能沟通」，用「把话说清楚」",
  },
  {
    question: "现在天天跟 AI 一块干活，这算一种本事吗，怎么练",
    expectDocs: ["dimensions/ai_collab.md"],
    note: "不说「AI 协作力」，用「跟 AI 一块干活」",
  },
  {
    question: "考哪些证是真的有用，哪些纯属浪费钱",
    expectDocs: ["resources/certifications.md"],
    note: "不说「认证体系」，用「浪费钱」",
  },
  {
    question: "简历上写做过数据，到什么程度才算真的会",
    expectDocs: ["roles/role_da_jr.md"],
    note: "不说「数据分析师」「入门达标」，用「到什么程度才算会」",
  },
  {
    question: "你们给我打的那个分，到底是怎么算的，我凭什么信",
    expectDocs: ["methodology/matching.md"],
    note: "不说「匹配度算法」「加权」，用「凭什么信」",
  },
  {
    question: "AI 产品经理和普通产品经理，干的活有什么不一样",
    expectDocs: ["roles/role_ai_pm.md", "roles/role_pm_mid.md"],
    note: "岗位辨析题，两个文档命中任一即算对",
  },
  {
    question: "我把简历传给你们，会不会被拿去做别的事",
    expectDocs: ["methodology/privacy-ethics.md"],
    note: "隐私顾虑的白话问法，不说「个人信息保护」「授权范围」",
  },
];

function markOf(r: CaseResult): string {
  return r.hit1 ? "✓✓" : r.hit3 ? "✓·" : "✗·";
}

async function main() {
  ensureDb();
  seedAll(true);

  const docs: RetrievalDoc[] = buildKbDocs();
  const { retrievers, vectorSkipReason } = buildRetrievers();
  const bm25 = retrievers.find((r) => r.mode === "bm25");
  if (!bm25) {
    console.error("未找到 BM25 检索器");
    process.exit(1);
  }

  console.log(`知识库文档数：${docs.length}`);
  console.log(`检索模式：${bm25.name}`);
  if (vectorSkipReason) console.log(`（${vectorSkipReason}）`);
  console.log("");

  const results: CaseResult[] = [];

  for (const [i, c] of CASES.entries()) {
    // 取全库排序，才知道期望文档到底排第几；Top3 判定仍只看前 3 名
    const hits = await bm25.search(docs, c.question, docs.length);
    const files = hits.map((h) => h.filename);
    const top3 = files.slice(0, 3);
    const hitIdx = files.findIndex((f) => c.expectDocs.includes(f));
    const rank = hitIdx >= 0 ? hitIdx + 1 : 0;

    const r: CaseResult = {
      index: i + 1,
      question: c.question,
      expectDocs: c.expectDocs,
      note: c.note,
      top3,
      rank,
      hit1: rank === 1,
      hit3: rank > 0 && rank <= 3,
    };
    results.push(r);

    console.log(`${markOf(r)} ${r.question}`);
    console.log(`     期望 ${r.expectDocs.join(" | ")}`);
    console.log(`     实得 ${r.top3.join(" | ") || "（空）"}`);
    console.log(
      `     期望文档位次 ${
        r.rank === 0 ? `零召回（全库 ${docs.length} 篇中未出现）` : `第 ${r.rank} 位 / 共 ${docs.length} 篇`
      }`
    );
  }

  const n = results.length;
  const top1 = results.filter((r) => r.hit1).length;
  const top3 = results.filter((r) => r.hit3).length;
  const missed = results.filter((r) => !r.hit3);
  const zeroRecall = missed.filter((r) => r.rank === 0);
  const rankFail = missed.length - zeroRecall.length;

  console.log("");
  console.log("──────────────────────────────────────────");
  console.log(`留出集：${n} 题`);
  console.log(`Top1 命中：${top1} / ${n}`);
  console.log(`Top3 命中：${top3} / ${n}`);
  console.log(
    `未命中 ${missed.length} 题 —— 零召回 ${zeroRecall.length} 题 / 排序失败 ${rankFail} 题`
  );

  if (missed.length > 0) {
    console.log("");
    console.log(`未命中明细（${missed.length} 题）：`);
    for (const f of missed) {
      const why = f.rank === 0 ? "零召回，全库未出现" : `排第 ${f.rank} 位`;
      console.log(`  · ${f.question}`);
      console.log(`    期望 ${f.expectDocs.join(" | ")}，${why}`);
      console.log(`    实得 ${f.top3.join(" | ") || "（空）"}`);
    }
  }

  // ── 报告文件 ────────────────────────────────────────────
  const outDir = join(process.cwd(), "kb-export");
  // 不依赖 kb:export 先跑过：目录不存在就创建，避免单独跑本脚本时失败
  mkdirSync(outDir, { recursive: true });
  const reportPath = join(outDir, "holdout-report.md");
  writeFileSync(
    reportPath,
    buildReport(results, docs.length, bm25.name, vectorSkipReason),
    "utf8"
  );
  console.log(`\n报告已写入 ${reportPath}`);

  console.log("");
  console.log("说明：本集题目刻意不含文档术语，且出题后未回改文档，");
  console.log("      用于估计真实用户白话提问下的泛化表现，不可与自测集混用比较。");
}

function buildReport(
  results: CaseResult[],
  docCount: number,
  modeName: string,
  vectorSkipReason: string | null
): string {
  const n = results.length;
  const top1 = results.filter((r) => r.hit1).length;
  const top3 = results.filter((r) => r.hit3).length;
  const missed = results.filter((r) => !r.hit3);
  const zeroRecall = missed.filter((r) => r.rank === 0);
  const rankFail = missed.filter((r) => r.rank > 3);

  const lines: string[] = [];

  lines.push("# 知识库留出集（holdout）验证报告");
  lines.push("");
  lines.push("> 由 `npm run kb:holdout` 自动生成，所有数字为本次实跑结果，未使用推测值。");
  lines.push("");

  lines.push("## 一、方法与判据");
  lines.push("");
  lines.push("| 项目 | 说明 |");
  lines.push("| --- | --- |");
  lines.push(`| 语料 | ${docCount} 篇（\`npm run kb:export\` 导出的全量文档） |`);
  lines.push(`| 检索模式 | ${modeName} |`);
  lines.push(
    vectorSkipReason
      ? `| 向量模式 | 未运行（${vectorSkipReason}） |`
      : "| 向量模式 | 已运行 |"
  );
  lines.push(`| 题目 | ${n} 道，刻意不含任何文档术语，均为用户口语问法 |`);
  lines.push("| 出题后是否回改文档 | 否，文档侧一个字未动 |");
  lines.push("| 判据 | 只看文档命中性（Top1 / Top3 是否召回到期望文档），不检查关键词 |");
  lines.push(
    "| 位次 | 按全库排序取期望文档的实际名次；`0` 表示全库未出现，即零召回 |"
  );
  lines.push("");

  lines.push("## 二、汇总");
  lines.push("");
  lines.push("| 指标 | 结果 |");
  lines.push("| --- | --- |");
  lines.push(`| Top1 命中 | ${top1} / ${n} |`);
  lines.push(`| Top3 命中 | ${top3} / ${n} |`);
  lines.push(`| 未命中 | ${missed.length} / ${n} |`);
  lines.push(`| 　其中零召回（全库未出现） | ${zeroRecall.length} 题 |`);
  lines.push(`| 　其中排序失败（召回但名次 > 3） | ${rankFail.length} 题 |`);
  lines.push("");

  lines.push("## 三、逐题明细");
  lines.push("");
  lines.push("判定：`✓✓` Top1 命中；`✓·` 进 Top3 但 Top1 错；`✗·` 未进 Top3。");
  lines.push("");
  lines.push("| # | 用户的白话问法 | 期望文档 | 实得 Top3 | 期望文档位次 | 判定 |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const r of results) {
    const rankText = r.rank === 0 ? "**未出现（零召回）**" : `第 ${r.rank} 位`;
    lines.push(
      `| ${r.index} | ${r.question} | ${r.expectDocs.join(" 或 ")} | ${
        r.top3.join(" / ") || "（空）"
      } | ${rankText} | ${markOf(r)} |`
    );
  }
  lines.push("");

  lines.push("## 四、失败题分类");
  lines.push("");
  lines.push("### 零召回：期望文档与问题零词面重合，BM25 打 0 分");
  lines.push("");
  if (zeroRecall.length === 0) {
    lines.push("无。");
  } else {
    for (const r of zeroRecall) {
      lines.push(`- **#${r.index}**「${r.question}」→ 期望 \`${r.expectDocs.join("` 或 `")}\`，全库 ${docCount} 篇中未出现。`);
      lines.push(`  - 实得 Top3：${r.top3.join(" / ") || "（空）"}`);
      lines.push(`  - 这题在测：${r.note}`);
    }
  }
  lines.push("");
  lines.push("### 排序失败：召回得到，但名次在 3 之后");
  lines.push("");
  if (rankFail.length === 0) {
    lines.push("无。");
  } else {
    for (const r of rankFail) {
      lines.push(`- **#${r.index}**「${r.question}」→ 期望 \`${r.expectDocs.join("` 或 `")}\`，排第 ${r.rank} 位。`);
      lines.push(`  - 实得 Top3：${r.top3.join(" / ") || "（空）"}`);
      lines.push(`  - 这题在测：${r.note}`);
    }
  }
  lines.push("");

  lines.push("## 五、局限");
  lines.push("");
  lines.push(`- ${n} 题样本量小，单题权重 ${(100 / n).toFixed(1)} 个百分点，不宜做小数点级比较，也不宜与自测集（25 题）的百分比做统计检验。`);
  lines.push("- 期望文档由团队判定；个别题允许两篇任一命中（如 #4、#11），判定存在余地。");
  lines.push("- 本报告只反映 **BM25 单路**检索的表现。平台侧使用向量检索与重排，表现需另行复测。");
  lines.push("- 本报告与 `kb:eval` 的自测集**不可混用比较**：自测集题目与语料同源，偏乐观。");
  lines.push("");

  lines.push("## 六、数据性质声明");
  lines.push("");
  lines.push(
    "知识图谱中的岗位需求指数、薪资区间、技能供需缺口等数值为参赛团队参考公开行业报告与招聘平台岗位描述自行构造的**模拟数据**，用于演示分析逻辑，不代表真实市场统计结论。"
  );
  lines.push("");

  return lines.join("\n");
}

main();
