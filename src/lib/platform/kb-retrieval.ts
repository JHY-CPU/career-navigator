/**
 * 知识库检索：两种模式
 *
 * BM25（关键词）：零依赖、离线可跑，但对同义改写无能为力。
 * 向量（语义）：能匹配「AI 会不会取代我」和文档里的「不可替代性」，
 * 但要调 embedding 接口、要 Key、要花时间。
 *
 * 为什么两种都留：平台用的是向量检索，只测 BM25 会高估或低估效果；
 * 但没有 Key 时也得能跑评估。两种模式的结果并列对比，
 * 还能看出哪些问题是「文档没写」（两种都召不回）、
 * 哪些是「措辞不匹配」（向量能召回、BM25 不能）——
 * 前者要补内容，后者要加同义表述，处置方式完全不同。
 */

export interface RetrievalDoc {
  filename: string;
  title: string;
  content: string;
}

export interface RetrievalHit {
  filename: string;
  score: number;
}

export interface Retriever {
  readonly name: string;
  readonly mode: "bm25" | "vector";
  /** 预热：向量模式需要先把文档全部嵌入 */
  prepare?(docs: RetrievalDoc[]): Promise<void>;
  search(docs: RetrievalDoc[], query: string, topK: number): Promise<RetrievalHit[]>;
}

// ── 中文分词 ────────────────────────────────────────────────
/**
 * bigram 分词
 *
 * 没引入分词库：为了评估脚本装一个分词依赖不值得，
 * bigram 对「能不能召回」这个判断已经够用，代价是排序精度略差。
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const m of text.toLowerCase().matchAll(/[a-z0-9]+/g)) {
    if (m[0].length >= 2) tokens.push(m[0]);
  }
  const cjk = text.replace(/[^一-龥]/g, " ");
  for (const seg of cjk.split(/\s+/)) {
    for (let i = 0; i + 1 < seg.length; i++) tokens.push(seg.slice(i, i + 2));
  }
  return tokens;
}

// ── BM25 ────────────────────────────────────────────────────
export class Bm25Retriever implements Retriever {
  readonly name = "BM25 关键词检索（本地）";
  readonly mode = "bm25" as const;

  async search(
    docs: RetrievalDoc[],
    query: string,
    topK: number
  ): Promise<RetrievalHit[]> {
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
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

      let score = 0;
      for (const q of qTokens) {
        const n = df.get(q) ?? 0;
        if (n === 0) continue;
        const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
        const f = tf.get(q) ?? 0;
        if (f === 0) continue;
        score +=
          idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (tokens.length / avgLen))));
      }
      // 标题命中是最强的相关性信号
      if (tokenize(doc.title).some((t) => qTokens.includes(t))) score *= 1.3;
      return { filename: doc.filename, score };
    });

    return scored
      .filter((s) => s.score > 0)
      .sort((a, c) => c.score - a.score)
      .slice(0, topK);
  }
}

// ── 向量检索 ────────────────────────────────────────────────
export interface EmbeddingConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  /** 单次请求最多嵌入多少条，避免超出接口限制 */
  batchSize: number;
}

export function readEmbeddingConfig(): EmbeddingConfig | null {
  // 优先用专门的 embedding 配置，其次复用通用 OpenAI 兼容配置
  const apiKey =
    process.env.EMBEDDING_API_KEY ??
    process.env.DASHSCOPE_API_KEY ??
    process.env.LLM_API_KEY;
  if (!apiKey) return null;

  const endpoint =
    process.env.EMBEDDING_ENDPOINT ??
    (process.env.DASHSCOPE_API_KEY
      ? "https://dashscope.aliyuncs.com/compatible-mode/v1/embeddings"
      : process.env.LLM_BASE_URL
        ? `${process.env.LLM_BASE_URL.replace(/\/$/, "")}/embeddings`
        : null);
  if (!endpoint) return null;

  return {
    endpoint,
    apiKey,
    model: process.env.EMBEDDING_MODEL ?? "text-embedding-v3",
    batchSize: Number(process.env.EMBEDDING_BATCH ?? 10),
  };
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

export class VectorRetriever implements Retriever {
  readonly mode = "vector" as const;
  readonly name: string;
  private vectors = new Map<string, number[]>();
  private cfg: EmbeddingConfig;

  constructor(cfg: EmbeddingConfig) {
    this.cfg = cfg;
    this.name = `向量语义检索（${cfg.model}）`;
  }

  private async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];

    // 分批：一次塞太多容易超出接口的单请求上限
    for (let i = 0; i < texts.length; i += this.cfg.batchSize) {
      const batch = texts.slice(i, i + this.cfg.batchSize);
      const res = await fetch(this.cfg.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.cfg.apiKey}`,
        },
        body: JSON.stringify({ model: this.cfg.model, input: batch }),
        signal: AbortSignal.timeout(60_000),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new Error(
          `embedding 接口返回 ${res.status}${detail ? `：${detail.slice(0, 200)}` : ""}`
        );
      }

      const body = (await res.json()) as {
        data?: Array<{ embedding?: number[]; index?: number }>;
      };
      const items = body.data ?? [];
      if (items.length !== batch.length) {
        throw new Error(
          `embedding 数量不匹配：请求 ${batch.length} 条，返回 ${items.length} 条`
        );
      }
      // 按 index 排序，不能假定接口按输入顺序返回
      const sorted = [...items].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      for (const it of sorted) {
        if (!it.embedding || it.embedding.length === 0) {
          throw new Error("embedding 返回了空向量");
        }
        out.push(it.embedding);
      }
    }
    return out;
  }

  async prepare(docs: RetrievalDoc[]): Promise<void> {
    // 嵌入时截断过长文档：多数 embedding 接口有输入长度上限，
    // 且文档开头已包含标题与摘要，信息密度最高
    const texts = docs.map((d) =>
      `${d.title}\n${d.content}`.slice(0, 2000)
    );
    const vecs = await this.embed(texts);
    docs.forEach((d, i) => this.vectors.set(d.filename, vecs[i]));
  }

  async search(
    docs: RetrievalDoc[],
    query: string,
    topK: number
  ): Promise<RetrievalHit[]> {
    if (this.vectors.size === 0) {
      throw new Error("向量检索需要先调用 prepare() 嵌入文档");
    }
    const [qv] = await this.embed([query]);

    return docs
      .map((d) => {
        const dv = this.vectors.get(d.filename);
        return { filename: d.filename, score: dv ? cosine(qv, dv) : 0 };
      })
      .filter((h) => h.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}

/** 按环境决定用哪些检索器 */
export function buildRetrievers(): {
  retrievers: Retriever[];
  vectorSkipReason: string | null;
} {
  const retrievers: Retriever[] = [new Bm25Retriever()];
  const cfg = readEmbeddingConfig();

  if (!cfg) {
    return {
      retrievers,
      vectorSkipReason:
        "未配置 embedding 接口（EMBEDDING_API_KEY 或 DASHSCOPE_API_KEY），" +
        "仅运行 BM25 关键词检索。",
    };
  }

  retrievers.push(new VectorRetriever(cfg));
  return { retrievers, vectorSkipReason: null };
}
