/**
 * 知识库效果评估：npm run kb:eval
 *
 * 说明清楚这个脚本测的是什么：它在**本地**用 BM25 检索对导出的文档集
 * 提 20 个问题，检查每题能否召回到期望的文档。
 *
 * 它不能替代在百宝箱上的真实评测——平台的向量检索与这里的关键词检索
 * 机制不同。但它验证的是我们能控制的那部分：文档切分粒度是否合理、
 * 内容覆盖是否完整、有没有哪类问题在文档集里根本找不到答案。
 * 这部分如果不过，上传到任何知识库都不会有好效果。
 *
 * 输出 kb-export/eval-report.md，作为「知识库效果评估报告」交付材料。
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureDb } from "../src/lib/db/migrate";
import { seedAll } from "../src/lib/seed";
import { buildKbDocs, type KbDoc } from "../src/lib/platform/kb-export";

interface EvalCase {
  question: string;
  /**
   * 可接受的召回文档（文件名片段），任一命中即算通过。
   *
   * 允许多个不是为了放宽标准，而是因为有些问题确实有多篇文档都含答案——
   * 「AI 协作力包含哪些技能」在维度篇和方法论篇里都有，检索到任一篇
   * 用户都能得到正确回答。强行只认一篇会把正确行为判成失败。
   */
  expectDocs: string[];
  /** 答案里应当出现的关键词，用于判断文档是否真的含有答案 */
  expectKeywords: string[];
  category: string;
}

const CASES: EvalCase[] = [
  {
    question: "AI 应用工程师需要哪些技能，达标线是多少",
    expectDocs: ["roles/role_ai_app"],
    expectKeywords: ["RAG", "提示词工程", "达标线"],
    category: "岗位能力要求",
  },
  {
    question: "AI 应用工程师的薪资水平和需求趋势怎么样",
    expectDocs: ["roles/role_ai_app"],
    expectKeywords: ["需求指数", "薪资区间"],
    category: "岗位市场状况",
  },
  {
    question: "前端开发工程师可以转到哪些岗位",
    expectDocs: ["roles/role_fe_mid"],
    expectKeywords: ["转型", "难度", "典型耗时"],
    category: "转岗路径",
  },
  {
    question: "从内容运营转 AI 产品经理难度大吗，要多久",
    expectDocs: ["roles/role_ai_pm"],
    expectKeywords: ["转型", "典型耗时"],
    category: "转岗路径",
  },
  {
    question: "业务分析师这个岗位 AI 替代风险高不高",
    expectDocs: ["roles/role_da_biz"],
    expectKeywords: ["AI 替代风险", "不可替代性"],
    category: "岗位市场状况",
  },
  {
    question: "技术负责人要求什么能力",
    expectDocs: ["roles/role_tech_lead"],
    expectKeywords: ["复杂判断", "端到端"],
    category: "岗位能力要求",
  },
  {
    question: "AI 协作力这个维度包含哪些具体技能",
    // 维度篇和方法论篇都覆盖这个主题，召回任一篇都能正确回答
    expectDocs: ["dimensions/ai_collab", "methodology/ai-era-skills"],
    expectKeywords: ["提示词工程", "RAG", "半衰期"],
    category: "能力维度",
  },
  {
    question: "不可替代性具体指什么能力",
    expectDocs: ["dimensions/irreplaceability", "methodology/ai-era-skills"],
    expectKeywords: ["判断", "负责"],
    category: "能力维度",
  },
  {
    question: "学 RAG 之前需要先掌握什么",
    expectDocs: ["dimensions/ai_collab"],
    expectKeywords: ["前置技能", "提示词工程"],
    category: "学习顺序",
  },
  {
    question: "数据素养维度有哪些技能和学习资源",
    expectDocs: ["dimensions/data_literacy"],
    expectKeywords: ["推荐学习资源", "供需缺口"],
    category: "能力维度",
  },
  {
    question: "沟通协作能力怎么提升，有推荐资源吗",
    expectDocs: ["dimensions/communication"],
    expectKeywords: ["推荐学习资源"],
    category: "学习资源",
  },
  {
    question: "岗位匹配度是怎么计算出来的",
    expectDocs: ["methodology/matching"],
    expectKeywords: ["权重", "达标线", "加权"],
    category: "方法论",
  },
  {
    question: "系统会不会因为我是女性或者学校不好而降低推荐",
    // 反偏见内容在匹配度篇与隐私伦理篇都有，两篇互相交叉引用
    expectDocs: ["methodology/matching", "methodology/privacy-ethics"],
    expectKeywords: ["不进入匹配度计算", "偏见自检"],
    category: "伦理",
  },
  {
    question: "职业路径是大模型编的还是有依据的",
    expectDocs: ["methodology/path-generation"],
    expectKeywords: ["两段式", "知识图谱", "只负责文字"],
    category: "方法论",
  },
  {
    question: "为什么阶段时长有下限，我学得快也不能缩短吗",
    expectDocs: ["methodology/path-generation"],
    expectKeywords: ["下限", "60%"],
    category: "方法论",
  },
  {
    question: "技能半衰期是什么意思，怎么算的",
    expectDocs: ["methodology/skill-decay"],
    expectKeywords: ["半衰期", "衰减", "有效分"],
    category: "方法论",
  },
  {
    question: "哪类能力过时最慢，最值得投入时间",
    expectDocs: ["methodology/skill-decay"],
    expectKeywords: ["沟通", "判断", "衰减最慢"],
    category: "职业策略",
  },
  {
    question: "AI 时代人还剩什么价值，怎么保持不可替代",
    expectDocs: ["methodology/ai-era-skills"],
    expectKeywords: ["把关", "判断", "审校"],
    category: "职业策略",
  },
  {
    question: "我的数据会被发给大模型吗，能删掉吗",
    expectDocs: ["methodology/privacy-ethics"],
    expectKeywords: ["脱敏", "撤回", "删除"],
    category: "伦理",
  },
  {
    question: "考认证有用吗，哪个认可度高",
    expectDocs: ["resources/certifications"],
    expectKeywords: ["市场认可度", "备考"],
    category: "学习资源",
  },
];

// ── 简易 BM25 ────────────────────────────────────────────────
/**
 * 中文分词用 bigram
 *
 * 没有引入分词库：为了 20 题的评估装一个分词依赖不值得，
 * 而 bigram 对中文检索的召回效果已经够用（会牺牲一些精度，
 * 但这里判断的是「能不能召回」不是「排序有多准」）。
 */
function tokenize(text: string): string[] {
  const normalized = text.toLowerCase().replace(/\s+/g, "");
  const tokens: string[] = [];

  // 英文与数字按词切
  for (const m of text.toLowerCase().matchAll(/[a-z0-9]+/g)) {
    if (m[0].length >= 2) tokens.push(m[0]);
  }
  // 中文按 bigram
  const cjk = normalized.replace(/[^一-龥]/g, " ");
  for (const seg of cjk.split(/\s+/)) {
    for (let i = 0; i + 1 < seg.length; i++) {
      tokens.push(seg.slice(i, i + 2));
    }
  }
  return tokens;
}

function bm25Search(
  docs: KbDoc[],
  query: string,
  topK = 3
): Array<{ doc: KbDoc; score: number }> {
  const k1 = 1.5;
  const b = 0.75;

  const docTokens = docs.map((d) => tokenize(d.content));
  const avgLen = docTokens.reduce((s, t) => s + t.length, 0) / docs.length;

  const df = new Map<string, number>();
  for (const tokens of docTokens) {
    for (const t of new Set(tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  }

  const qTokens = [...new Set(tokenize(query))];
  const scored = docs.map((doc, i) => {
    const tokens = docTokens[i];
    const len = tokens.length;
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

    let score = 0;
    for (const q of qTokens) {
      const n = df.get(q) ?? 0;
      if (n === 0) continue;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      const f = tf.get(q) ?? 0;
      if (f === 0) continue;
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (len / avgLen))));
    }
    // 标题命中加权：标题是最强的相关性信号
    if (tokenize(doc.title).some((t) => qTokens.includes(t))) score *= 1.3;
    return { doc, score };
  });

  return scored
    .filter((s) => s.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, topK);
}

interface CaseResult extends EvalCase {
  hitRank: number | null;
  /** 实际命中的那篇文档 */
  matchedDoc: string | null;
  top3: string[];
  keywordsFound: string[];
  keywordsMissing: string[];
  pass: boolean;
}

function main() {
  ensureDb();
  seedAll();
  const docs = buildKbDocs();

  const results: CaseResult[] = CASES.map((c) => {
    const hits = bm25Search(docs, c.question, 3);
    // 任一可接受文档命中即算，取最靠前的那个排名
    const rank = hits.findIndex((h) =>
      c.expectDocs.some((e) => h.doc.filename.includes(e))
    );
    const matchedDoc = rank >= 0 ? hits[rank].doc : null;

    // 关键词要在实际召回的那篇里存在——召回对了但那篇没答案也是失败。
    // 没召回时退回检查第一个期望文档，便于定位是内容缺失还是检索问题。
    const target =
      matchedDoc ?? docs.find((d) => d.filename.includes(c.expectDocs[0]));
    const found: string[] = [];
    const missing: string[] = [];
    for (const kw of c.expectKeywords) {
      if (target && target.content.includes(kw)) found.push(kw);
      else missing.push(kw);
    }

    return {
      ...c,
      hitRank: rank >= 0 ? rank + 1 : null,
      matchedDoc: matchedDoc?.filename ?? null,
      top3: hits.map((h) => h.doc.filename),
      keywordsFound: found,
      keywordsMissing: missing,
      // 判定标准：可接受文档之一进 top3，且该篇含全部期望关键词
      pass: rank >= 0 && rank < 3 && missing.length === 0,
    };
  });

  const passed = results.filter((r) => r.pass).length;
  const top1 = results.filter((r) => r.hitRank === 1).length;
  const notRecalled = results.filter((r) => r.hitRank === null);
  const kwMissing = results.filter((r) => r.keywordsMissing.length > 0);

  // ── 控制台摘要 ──────────────────────────────────────────
  console.log(`\n知识库检索评估：${passed}/${results.length} 通过`);
  console.log(`  Top1 命中：${top1}/${results.length}`);
  console.log(
    `  Top3 命中：${results.filter((r) => r.hitRank !== null && r.hitRank <= 3).length}/${results.length}`
  );
  if (notRecalled.length > 0) {
    console.log(`\n未召回到期望文档（${notRecalled.length} 题）：`);
    for (const r of notRecalled) {
      console.log(`  「${r.question}」`);
      console.log(`    期望其一：${r.expectDocs.join(" 或 ")}`);
      console.log(`    实际 top3：${r.top3.join(", ") || "（无结果）"}`);
    }
  }
  if (kwMissing.length > 0) {
    console.log(`\n期望文档缺少关键词（${kwMissing.length} 题）：`);
    for (const r of kwMissing) {
      console.log(
        `  「${r.question}」→ ${r.matchedDoc ?? r.expectDocs[0]} 缺少：${r.keywordsMissing.join("、")}`
      );
    }
  }

  // ── 报告文件 ────────────────────────────────────────────
  const byCategory = new Map<string, { total: number; passed: number }>();
  for (const r of results) {
    const c = byCategory.get(r.category) ?? { total: 0, passed: 0 };
    c.total++;
    if (r.pass) c.passed++;
    byCategory.set(r.category, c);
  }

  const report = [
    "# 知识库效果评估报告",
    "",
    `评估时间：${new Date().toISOString()}`,
    "",
    "## 评估方法与局限",
    "",
    "本评估在**本地**用 BM25 关键词检索（中文 bigram 分词）对导出的知识库文档集提问，",
    "检查每个问题能否召回到期望文档，以及期望文档中是否真的包含答案关键词。",
    "",
    "**这个评估不能替代在百宝箱平台上的真实评测**——平台使用向量检索，与关键词检索的",
    "机制不同，召回结果会有差异。本评估验证的是我们能控制的部分：",
    "",
    "- 文档切分粒度是否合理（一个问题能否定位到单一文档）",
    "- 内容覆盖是否完整（有没有哪类问题在文档集里根本找不到答案）",
    "- 关键信息是否真的写进了文档（而不是我们以为写了）",
    "",
    "这部分不过关，上传到任何知识库都不会有好效果。",
    "",
    "## 总体结果",
    "",
    `| 指标 | 结果 |`,
    `| --- | --- |`,
    `| 用例总数 | ${results.length} |`,
    `| 通过（期望文档进 Top3 且关键词齐全） | ${passed} (${Math.round((passed / results.length) * 100)}%) |`,
    `| Top1 命中 | ${top1} (${Math.round((top1 / results.length) * 100)}%) |`,
    `| Top3 命中 | ${results.filter((r) => r.hitRank !== null && r.hitRank <= 3).length} |`,
    `| 未召回 | ${notRecalled.length} |`,
    `| 期望文档缺关键词 | ${kwMissing.length} |`,
    "",
    "## 分类结果",
    "",
    "| 问题类别 | 通过 / 总数 |",
    "| --- | --- |",
    ...[...byCategory.entries()].map(([k, v]) => `| ${k} | ${v.passed} / ${v.total} |`),
    "",
    "## 逐题明细",
    "",
    "| # | 问题 | 命中文档 | 排名 | 关键词 | 结果 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...results.map(
      (r, i) =>
        `| ${i + 1} | ${r.question} | \`${r.matchedDoc ?? r.expectDocs.join(" / ")}\` | ${
          r.hitRank ?? "未召回"
        } | ${r.keywordsFound.length}/${r.expectKeywords.length}${
          r.keywordsMissing.length > 0 ? `（缺：${r.keywordsMissing.join("、")}）` : ""
        } | ${r.pass ? "通过" : "失败"} |`
    ),
    "",
    "## 文档集信息",
    "",
    `共 ${docs.length} 篇文档，总计 ${docs.reduce((s, d) => s + d.chars, 0)} 字符，`,
    `平均每篇 ${Math.round(docs.reduce((s, d) => s + d.chars, 0) / docs.length)} 字符。`,
    "",
    "| 文档 | 分类 | 字符数 |",
    "| --- | --- | --- |",
    ...docs.map((d) => `| \`${d.filename}\` | ${d.category} | ${d.chars} |`),
    "",
  ].join("\n");

  const path = join(process.cwd(), "kb-export", "eval-report.md");
  writeFileSync(path, report, "utf8");
  console.log(`\n报告已写入 ${path}`);

  if (passed < results.length) process.exitCode = 1;
}

main();
