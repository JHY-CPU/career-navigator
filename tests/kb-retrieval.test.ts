/**
 * 知识库检索
 *
 * BM25 是评估脚本的基础设施，它错了整份评估报告都不可信。
 * 向量检索这里只测不需要网络的部分（配置读取、余弦、批次校验）。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  tokenize,
  Bm25Retriever,
  readEmbeddingConfig,
  buildRetrievers,
  type RetrievalDoc,
} from "../src/lib/platform/kb-retrieval";

const DOCS: RetrievalDoc[] = [
  {
    filename: "roles/ai-app.md",
    title: "AI 应用工程师",
    content:
      "# AI 应用工程师\n岗位族技术。需要 RAG 与向量检索、提示词工程、Agent 与工具编排。" +
      "达标线分别是 75、70、72。需求指数 88，薪资中位 34k。",
  },
  {
    filename: "roles/frontend.md",
    title: "前端开发工程师",
    content:
      "# 前端开发工程师\n需要 JavaScript、React 生态、工程化与部署。" +
      "可以转向全栈工程师，难度 0.4，典型耗时 18 个月。",
  },
  {
    filename: "methodology/decay.md",
    title: "技能半衰期与终身学习",
    content:
      "# 技能半衰期\n每项技能有知识半衰期，表示多久后掌握程度衰减一半。" +
      "AI 工具类 18-24 个月，沟通判断类 96-120 个月，衰减最慢。",
  },
];

describe("中文 bigram 分词", () => {
  test("中文按二字切分", () => {
    const t = tokenize("职业发展");
    assert.deepEqual(t, ["职业", "业发", "发展"]);
  });

  test("英文与数字按词切，单字符丢弃", () => {
    const t = tokenize("RAG a 88 k8s");
    assert.ok(t.includes("rag"));
    assert.ok(t.includes("88"));
    assert.ok(t.includes("k8s"));
    assert.ok(!t.includes("a"), "单字符没有区分度");
  });

  test("中英混排两类都出", () => {
    const t = tokenize("学习 RAG 检索");
    assert.ok(t.includes("rag"));
    assert.ok(t.includes("学习"));
    assert.ok(t.includes("检索"));
  });

  test("标点不产生跨词 bigram", () => {
    // 「工程，师」不该被切成「程师」这种跨标点的组合
    const t = tokenize("工程，师傅");
    assert.ok(!t.includes("程师"), `不应跨标点：${t.join(",")}`);
  });

  test("空字符串与纯标点返回空数组", () => {
    assert.deepEqual(tokenize(""), []);
    assert.deepEqual(tokenize("，。！"), []);
  });
});

describe("BM25 检索", () => {
  const r = new Bm25Retriever();

  test("能召回含关键词的文档", async () => {
    const hits = await r.search(DOCS, "RAG 与向量检索的达标线", 3);
    assert.ok(hits.length > 0);
    assert.equal(hits[0].filename, "roles/ai-app.md");
  });

  test("标题命中权重更高", async () => {
    const hits = await r.search(DOCS, "技能半衰期", 3);
    assert.equal(hits[0].filename, "methodology/decay.md");
  });

  test("按分数降序返回且不超过 topK", async () => {
    const hits = await r.search(DOCS, "工程师", 2);
    assert.ok(hits.length <= 2);
    for (let i = 1; i < hits.length; i++) {
      assert.ok(hits[i - 1].score >= hits[i].score, "应按分数降序");
    }
  });

  test("完全无关的查询返回空", async () => {
    const hits = await r.search(DOCS, "红烧肉的做法", 3);
    assert.equal(hits.length, 0, `应无结果，实际：${hits.map((h) => h.filename)}`);
  });

  test("空查询返回空而不抛错", async () => {
    assert.deepEqual(await r.search(DOCS, "", 3), []);
  });

  test("单篇文档集不会因 idf 除零而崩", async () => {
    const hits = await r.search([DOCS[0]], "RAG", 3);
    assert.ok(Array.isArray(hits));
  });

  test("分数为有限数，不出现 NaN", async () => {
    const hits = await r.search(DOCS, "AI 应用工程师 RAG 提示词", 3);
    for (const h of hits) {
      assert.ok(Number.isFinite(h.score), `分数异常：${h.score}`);
      assert.ok(h.score > 0);
    }
  });

  test("区分度：更相关的文档排在前面", async () => {
    const hits = await r.search(DOCS, "React 生态与工程化", 3);
    assert.equal(hits[0].filename, "roles/frontend.md");
  });
});

describe("Embedding 配置读取", () => {
  const saved = {
    emb: process.env.EMBEDDING_API_KEY,
    dash: process.env.DASHSCOPE_API_KEY,
    llm: process.env.LLM_API_KEY,
    ep: process.env.EMBEDDING_ENDPOINT,
    base: process.env.LLM_BASE_URL,
  };

  function clearAll() {
    delete process.env.EMBEDDING_API_KEY;
    delete process.env.DASHSCOPE_API_KEY;
    delete process.env.LLM_API_KEY;
    delete process.env.EMBEDDING_ENDPOINT;
    delete process.env.LLM_BASE_URL;
  }

  function restore() {
    clearAll();
    for (const [k, v] of [
      ["EMBEDDING_API_KEY", saved.emb],
      ["DASHSCOPE_API_KEY", saved.dash],
      ["LLM_API_KEY", saved.llm],
      ["EMBEDDING_ENDPOINT", saved.ep],
      ["LLM_BASE_URL", saved.base],
    ] as const) {
      if (v !== undefined) process.env[k] = v;
    }
  }

  test("没有任何 Key 时返回 null", () => {
    clearAll();
    assert.equal(readEmbeddingConfig(), null);
    restore();
  });

  test("DashScope Key 自动补默认端点", () => {
    clearAll();
    process.env.DASHSCOPE_API_KEY = "sk-test";
    const cfg = readEmbeddingConfig();
    assert.ok(cfg);
    assert.match(cfg!.endpoint, /dashscope/);
    assert.ok(cfg!.model.length > 0);
    restore();
  });

  test("通用 base url 拼出 /embeddings 且不产生双斜杠", () => {
    clearAll();
    process.env.LLM_API_KEY = "sk-test";
    process.env.LLM_BASE_URL = "https://api.example.com/v1/";
    const cfg = readEmbeddingConfig();
    assert.equal(cfg?.endpoint, "https://api.example.com/v1/embeddings");
    restore();
  });

  test("有 Key 但无端点也无法推断时返回 null", () => {
    clearAll();
    process.env.EMBEDDING_API_KEY = "sk-test";
    assert.equal(readEmbeddingConfig(), null, "缺端点应视为未配置");
    restore();
  });

  test("显式端点优先", () => {
    clearAll();
    process.env.EMBEDDING_API_KEY = "sk-test";
    process.env.EMBEDDING_ENDPOINT = "https://custom/embed";
    assert.equal(readEmbeddingConfig()?.endpoint, "https://custom/embed");
    restore();
  });

  test("未配置时只返回 BM25 并给出跳过原因", () => {
    clearAll();
    const { retrievers, vectorSkipReason } = buildRetrievers();
    assert.equal(retrievers.length, 1);
    assert.equal(retrievers[0].mode, "bm25");
    assert.ok(vectorSkipReason && vectorSkipReason.includes("EMBEDDING_API_KEY"));
    restore();
  });

  test("配置后返回两个检索器且无跳过原因", () => {
    clearAll();
    process.env.DASHSCOPE_API_KEY = "sk-test";
    const { retrievers, vectorSkipReason } = buildRetrievers();
    assert.equal(retrievers.length, 2);
    assert.deepEqual(
      retrievers.map((r) => r.mode).sort(),
      ["bm25", "vector"]
    );
    assert.equal(vectorSkipReason, null);
    restore();
  });
});
