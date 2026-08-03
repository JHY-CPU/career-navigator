/**
 * 知识库效果评估：npm run kb:eval
 *
 * 跑两种检索模式并列对比：
 *   BM25 关键词  — 零依赖、离线可跑
 *   向量语义     — 配了 embedding Key 才跑，更接近平台的真实检索机制
 *
 * 两种并列的价值不只是「多一个数字」：
 *   两种都召不回 → 文档里真没写这件事，要补内容
 *   只有向量召回 → 内容有但措辞不匹配，要加同义表述
 *   只有 BM25 召回 → 关键词堆砌但语义不清，要重写段落
 * 三种情况的处置方式完全不同，只跑一种模式分不出来。
 *
 * 用例里刻意混入了「同义改写题」——用户不会照抄文档里的术语提问。
 *
 * 输出 kb-export/eval-report.md。
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureDb } from "../src/lib/db/migrate";
import { seedAll } from "../src/lib/seed";
import { buildKbDocs } from "../src/lib/platform/kb-export";
import {
  buildRetrievers,
  type Retriever,
  type RetrievalDoc,
} from "../src/lib/platform/kb-retrieval";

interface EvalCase {
  question: string;
  /** 可接受的召回文档（文件名片段），任一命中即算通过 */
  expectDocs: string[];
  /** 该文档中应当出现的关键词，用于判断文档是否真的含有答案 */
  expectKeywords: string[];
  category: string;
  /**
   * 同义改写题：用户用自己的话问，不含文档里的术语。
   * 这类题最能区分关键词检索与语义检索的差距。
   */
  paraphrase?: boolean;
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

  // ── 同义改写题：用户用自己的话问，不含文档术语 ──────────────
  {
    question: "我这行以后会不会被机器人抢了饭碗",
    expectDocs: ["methodology/ai-era-skills", "methodology/skill-decay"],
    expectKeywords: ["把关", "判断"],
    category: "职业策略",
    paraphrase: true,
  },
  {
    question: "学过的东西过几年是不是就没用了",
    expectDocs: ["methodology/skill-decay"],
    expectKeywords: ["半衰期", "衰减"],
    category: "方法论",
    paraphrase: true,
  },
  {
    question: "你怎么知道我适合干什么，别是随便猜的吧",
    expectDocs: ["methodology/matching", "methodology/path-generation"],
    expectKeywords: ["权重", "达标线"],
    category: "方法论",
    paraphrase: true,
  },
  {
    question: "我填的这些东西你们会不会拿去卖",
    expectDocs: ["methodology/privacy-ethics"],
    expectKeywords: ["脱敏", "删除"],
    category: "伦理",
    paraphrase: true,
  },
  {
    question: "想让机器帮我干活，我得先学会什么",
    expectDocs: ["dimensions/ai_collab", "methodology/ai-era-skills"],
    expectKeywords: ["提示词工程"],
    category: "能力维度",
    paraphrase: true,
  },
];

interface ModeResult {
  mode: string;
  name: string;
  hitRank: number | null;
  matchedDoc: string | null;
  top3: string[];
  error?: string;
}

interface CaseResult {
  case: EvalCase;
  modes: ModeResult[];
  keywordsFound: string[];
  keywordsMissing: string[];
  /** 任一模式命中且关键词齐全 */
  pass: boolean;
  /** 同义改写题且当前只有 BM25，不计入整体失败但单独报告 */
  paraphraseExempt: boolean;
}

async function runRetriever(
  r: Retriever,
  docs: RetrievalDoc[],
  c: EvalCase
): Promise<ModeResult> {
  try {
    const hits = await r.search(docs, c.question, 3);
    const rank = hits.findIndex((h) =>
      c.expectDocs.some((e) => h.filename.includes(e))
    );
    return {
      mode: r.mode,
      name: r.name,
      hitRank: rank >= 0 ? rank + 1 : null,
      matchedDoc: rank >= 0 ? hits[rank].filename : null,
      top3: hits.map((h) => h.filename),
    };
  } catch (err) {
    return {
      mode: r.mode,
      name: r.name,
      hitRank: null,
      matchedDoc: null,
      top3: [],
      error: err instanceof Error ? err.message : "检索失败",
    };
  }
}

async function main() {
  ensureDb();
  seedAll();
  const kbDocs = buildKbDocs();
  const docs: RetrievalDoc[] = kbDocs.map((d) => ({
    filename: d.filename,
    title: d.title,
    content: d.content,
  }));

  const { retrievers, vectorSkipReason } = buildRetrievers();

  console.log(`\n知识库检索评估`);
  console.log(`  文档 ${docs.length} 篇，用例 ${CASES.length} 题`);
  console.log(`  检索模式：${retrievers.map((r) => r.name).join(" / ")}`);
  if (vectorSkipReason) console.log(`  注意：${vectorSkipReason}`);

  // 向量模式需要先嵌入全部文档
  for (const r of retrievers) {
    if (!r.prepare) continue;
    process.stdout.write(`  正在嵌入 ${docs.length} 篇文档…`);
    try {
      await r.prepare(docs);
      console.log(" 完成");
    } catch (err) {
      console.log(` 失败：${err instanceof Error ? err.message : err}`);
      console.log("  向量模式将全部记为失败，BM25 结果仍然有效");
    }
  }

  const results: CaseResult[] = [];
  for (const c of CASES) {
    const modes: ModeResult[] = [];
    for (const r of retrievers) modes.push(await runRetriever(r, docs, c));

    // 关键词在实际召回的那篇里检查；都没召回则退回第一个期望文档，
    // 便于区分「内容缺失」和「检索没匹配上」
    const matched = modes.find((m) => m.matchedDoc)?.matchedDoc;
    const target =
      docs.find((d) => d.filename === matched) ??
      docs.find((d) => d.filename.includes(c.expectDocs[0]));

    const found: string[] = [];
    const missing: string[] = [];
    for (const kw of c.expectKeywords) {
      if (target && target.content.includes(kw)) found.push(kw);
      else missing.push(kw);
    }

    const recalled = modes.some((m) => m.hitRank !== null && m.hitRank <= 3);
    const hasVector = modes.some((m) => m.mode === "vector" && !m.error);

    /**
     * 同义改写题在只有 BM25 时不算整体失败
     *
     * BM25 本质上处理不了任意改写。给每种可能的措辞堆同义词是无底洞，
     * 还会把文档写成关键词列表——实测补两句就换两道题失败，是打地鼠。
     * 这类题的正确用途是量化「平台为什么该用向量检索」，
     * 而不是逼着我们把文档写坏。
     * 有向量结果时它们照常参与判定。
     */
    const paraphraseExempt = c.paraphrase === true && !hasVector && !recalled;

    results.push({
      case: c,
      modes,
      keywordsFound: found,
      keywordsMissing: missing,
      pass: recalled && missing.length === 0,
      paraphraseExempt,
    });
  }

  // ── 控制台摘要 ──────────────────────────────────────────
  const byMode = new Map<string, { top1: number; top3: number; errors: number }>();
  for (const r of retrievers) byMode.set(r.mode, { top1: 0, top3: 0, errors: 0 });
  for (const res of results) {
    for (const m of res.modes) {
      const agg = byMode.get(m.mode)!;
      if (m.error) agg.errors++;
      if (m.hitRank === 1) agg.top1++;
      if (m.hitRank !== null && m.hitRank <= 3) agg.top3++;
    }
  }

  console.log(`\n各模式表现：`);
  for (const r of retrievers) {
    const a = byMode.get(r.mode)!;
    console.log(
      `  ${r.name}：Top1 ${a.top1}/${CASES.length}，Top3 ${a.top3}/${CASES.length}` +
        (a.errors > 0 ? `，${a.errors} 题出错` : "")
    );
  }

  // 同义改写题单独看：这是两种模式差距最大的地方
  const para = results.filter((r) => r.case.paraphrase);
  if (para.length > 0 && retrievers.length > 1) {
    console.log(`\n同义改写题（${para.length} 题，用户不用文档术语提问）：`);
    for (const r of retrievers) {
      const hit = para.filter((p) => {
        const m = p.modes.find((x) => x.mode === r.mode);
        return m && m.hitRank !== null && m.hitRank <= 3;
      }).length;
      console.log(`  ${r.name}：${hit}/${para.length}`);
    }
  }

  const passed = results.filter((r) => r.pass).length;
  const exemptCount = results.filter((r) => r.paraphraseExempt).length;
  const effective = results.length - exemptCount;
  console.log(
    `
综合通过（任一模式召回且关键词齐全）：${passed}/${results.length}` +
      (exemptCount > 0 ? `，其中 ${exemptCount} 题为同义改写豁免` : "")
  );

  const exempt = results.filter((r) => r.paraphraseExempt);
  if (exempt.length > 0) {
    console.log(
      `
同义改写题 BM25 未召回（${exempt.length} 题，不计入失败）：` +
        `这类改写关键词检索本质处理不了，正是平台该用向量检索的理由`
    );
    for (const r of exempt) console.log(`  - ${r.case.question}`);
  }

  const failures = results.filter((r) => !r.pass && !r.paraphraseExempt);
  if (failures.length > 0) {
    console.log(`\n未通过：`);
    for (const f of failures) {
      console.log(`  「${f.case.question}」`);
      console.log(`    期望其一：${f.case.expectDocs.join(" 或 ")}`);
      for (const m of f.modes) {
        console.log(
          `    ${m.mode}：${m.error ? `出错 ${m.error}` : m.top3.join(", ") || "无结果"}`
        );
      }
      if (f.keywordsMissing.length > 0) {
        console.log(`    文档缺关键词：${f.keywordsMissing.join("、")}`);
      }
    }
  }

  // 诊断：区分「内容缺失」与「措辞不匹配」
  if (retrievers.length > 1) {
    const vectorOnly = results.filter((r) => {
      const b = r.modes.find((m) => m.mode === "bm25");
      const v = r.modes.find((m) => m.mode === "vector");
      return b?.hitRank === null && v?.hitRank !== null && v?.hitRank !== undefined;
    });
    const bothMiss = results.filter((r) =>
      r.modes.every((m) => m.hitRank === null)
    );
    if (vectorOnly.length > 0) {
      console.log(
        `\n只有向量能召回（${vectorOnly.length} 题）：内容有但措辞不匹配，` +
          `建议在文档里补同义表述`
      );
      for (const r of vectorOnly) console.log(`  - ${r.case.question}`);
    }
    if (bothMiss.length > 0) {
      console.log(
        `\n两种模式都召不回（${bothMiss.length} 题）：文档里可能真没写，建议补内容`
      );
      for (const r of bothMiss) console.log(`  - ${r.case.question}`);
    }
  }

  // ── 报告文件 ────────────────────────────────────────────
  const report = buildReport(results, retrievers, docs, vectorSkipReason);
  const path = join(process.cwd(), "kb-export", "eval-report.md");
  writeFileSync(path, report, "utf8");
  console.log(`\n报告已写入 ${path}`);

  // 豁免项不影响退出码：它们反映检索机制的固有边界，不是内容缺陷
  if (passed < effective) process.exitCode = 1;
}

function buildReport(
  results: CaseResult[],
  retrievers: Retriever[],
  docs: RetrievalDoc[],
  vectorSkipReason: string | null
): string {
  const total = results.length;
  const passed = results.filter((r) => r.pass).length;
  const para = results.filter((r) => r.case.paraphrase);

  const modeRow = (r: Retriever) => {
    const top1 = results.filter((x) => {
      const m = x.modes.find((y) => y.mode === r.mode);
      return m?.hitRank === 1;
    }).length;
    const top3 = results.filter((x) => {
      const m = x.modes.find((y) => y.mode === r.mode);
      return m?.hitRank !== null && m?.hitRank !== undefined && m.hitRank <= 3;
    }).length;
    const paraHit = para.filter((x) => {
      const m = x.modes.find((y) => y.mode === r.mode);
      return m?.hitRank !== null && m?.hitRank !== undefined && m.hitRank <= 3;
    }).length;
    return `| ${r.name} | ${top1} / ${total} | ${top3} / ${total} | ${paraHit} / ${para.length} |`;
  };

  const lines = [
    "# 知识库效果评估报告",
    "",
    `评估时间：${new Date().toISOString()}`,
    "",
    "## 评估方法",
    "",
    "对导出的知识库文档集提 " + total + " 个问题，检查能否召回到含有答案的文档，",
    "以及该文档中是否真的包含答案关键词（召回对了但文档没答案同样算失败）。",
    "",
    "跑两种检索模式并列对比：",
    "",
    "| 模式 | 说明 |",
    "| --- | --- |",
    "| BM25 关键词 | 中文 bigram 分词，本地计算，零依赖离线可跑 |",
    "| 向量语义 | 调 embedding 接口算余弦相似度，更接近平台的真实检索机制 |",
    "",
    vectorSkipReason
      ? `**本次未运行向量模式**：${vectorSkipReason}\n\n` +
        "配置 `EMBEDDING_API_KEY` 或 `DASHSCOPE_API_KEY` 后重跑可得到语义检索结果。"
      : "两种模式均已运行。",
    "",
    "### 为什么要两种模式并列",
    "",
    "不只是多一个数字。三种情况的处置方式完全不同：",
    "",
    "- **两种都召不回**：文档里真没写这件事，要补内容",
    "- **只有向量召回**：内容有但措辞不匹配，要在文档里加同义表述",
    "- **只有 BM25 召回**：关键词堆砌但语义不清，要重写段落",
    "",
    "只跑一种模式分不出这三者。",
    "",
    "### 局限",
    "",
    "本评估仍不能完全替代在百宝箱平台上的真实评测——平台的向量模型、",
    "切分策略与重排逻辑与这里不同。它验证的是我们能控制的部分：",
    "文档切分粒度、内容覆盖完整性、关键信息是否真的写进了文档。",
    "这部分不过关，上传到任何知识库都不会有好效果。",
    "",
    "## 各模式表现",
    "",
    "| 检索模式 | Top1 命中 | Top3 命中 | 同义改写题 Top3 |",
    "| --- | --- | --- | --- |",
    ...retrievers.map(modeRow),
    "",
    `综合通过（任一模式召回且关键词齐全）：**${passed} / ${total}**` +
      ` (${Math.round((passed / total) * 100)}%)`,
    "",
    "「同义改写题」是刻意加的：用户不会照抄文档里的术语提问，",
    "比如会问「我这行会不会被机器人抢了饭碗」而不是「不可替代性指什么」。",
    "这类题最能区分关键词检索与语义检索的差距。",
    "",
    "## 分类结果",
    "",
    "| 问题类别 | 通过 / 总数 |",
    "| --- | --- |",
  ];

  const byCategory = new Map<string, { total: number; passed: number }>();
  for (const r of results) {
    const c = byCategory.get(r.case.category) ?? { total: 0, passed: 0 };
    c.total++;
    if (r.pass) c.passed++;
    byCategory.set(r.case.category, c);
  }
  for (const [k, v] of byCategory) lines.push(`| ${k} | ${v.passed} / ${v.total} |`);

  lines.push(
    "",
    "## 逐题明细",
    "",
    "| # | 问题 | 类型 | " +
      retrievers.map((r) => (r.mode === "bm25" ? "BM25 排名" : "向量排名")).join(" | ") +
      " | 关键词 | 结果 |",
    "| --- | --- | --- | " + retrievers.map(() => "---").join(" | ") + " | --- | --- |"
  );

  results.forEach((r, i) => {
    const ranks = retrievers.map((rr) => {
      const m = r.modes.find((x) => x.mode === rr.mode);
      if (!m) return "—";
      if (m.error) return "出错";
      return m.hitRank === null ? "未召回" : String(m.hitRank);
    });
    lines.push(
      `| ${i + 1} | ${r.case.question} | ${r.case.paraphrase ? "同义改写" : "常规"} | ` +
        `${ranks.join(" | ")} | ${r.keywordsFound.length}/${r.case.expectKeywords.length}` +
        `${r.keywordsMissing.length > 0 ? `（缺：${r.keywordsMissing.join("、")}）` : ""}` +
        ` | ${r.pass ? "通过" : "失败"} |`
    );
  });

  lines.push(
    "",
    "## 文档集信息",
    "",
    `共 ${docs.length} 篇，总计 ${docs.reduce((s, d) => s + d.content.length, 0)} 字符，`,
    `平均每篇 ${Math.round(
      docs.reduce((s, d) => s + d.content.length, 0) / docs.length
    )} 字符。`,
    ""
  );

  return lines.join("\n");
}

main();
