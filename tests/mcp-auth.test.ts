/**
 * MCP 鉴权与平台响应解析
 *
 * 鉴权这块出错的后果是画像数据公网可读、任务可被任意写入，
 * 所以每条分支都要测到，包括「忘配密钥」这种运维失误。
 */
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { verifyMcpRequest, mcpAuthStatus, MIN_SECRET_LENGTH } from "../src/lib/mcp/auth";
import { parseReply } from "../src/lib/platform/tbox";
import { sanitizeOutbound } from "../src/lib/integrations/types";

const VALID = "a".repeat(MIN_SECRET_LENGTH) + "-real-secret";

function reqWith(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/mcp", { method: "POST", headers });
}

const saved = {
  secret: process.env.MCP_SHARED_SECRET,
  env: process.env.NODE_ENV,
};

/**
 * NODE_ENV 在 Next 的类型里是只读的，但运行时可写。
 * 用 defineProperty 会因为缺 enumerable 被 process.env 的代理拒绝，
 * 所以直接赋值 + 断言。
 */
const env = process.env as Record<string, string | undefined>;

afterEach(() => {
  if (saved.secret === undefined) delete process.env.MCP_SHARED_SECRET;
  else process.env.MCP_SHARED_SECRET = saved.secret;
  if (saved.env === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = saved.env;
});

function setEnv(nodeEnv: string) {
  env.NODE_ENV = nodeEnv;
}

describe("MCP 鉴权", () => {
  test("未配置密钥：开发环境放行", () => {
    delete process.env.MCP_SHARED_SECRET;
    setEnv("development");
    const r = verifyMcpRequest(reqWith());
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.mode, "dev_open");
  });

  test("未配置密钥：生产环境拒绝服务", () => {
    // 忘配密钥就上线，端点等于把用户数据挂在公网上。
    // 宁可整个端点不可用，也不能默认放行。
    delete process.env.MCP_SHARED_SECRET;
    setEnv("production");
    const r = verifyMcpRequest(reqWith());
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.status, 500);
      assert.match(r.message, /MCP_SHARED_SECRET/);
    }
  });

  test("密钥过短被拒绝", () => {
    process.env.MCP_SHARED_SECRET = "short";
    setEnv("production");
    const r = verifyMcpRequest(reqWith({ Authorization: "Bearer short" }));
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.status, 500);
  });

  test("已配置密钥但请求无凭证：401", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    const r = verifyMcpRequest(reqWith());
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.status, 401);
      assert.match(r.message, /缺少凭证/);
    }
  });

  test("Bearer 正确凭证通过", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    const r = verifyMcpRequest(reqWith({ Authorization: `Bearer ${VALID}` }));
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.mode, "verified");
  });

  test("X-MCP-Secret 头也接受（有平台不允许改 Authorization）", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    const r = verifyMcpRequest(reqWith({ "X-MCP-Secret": VALID }));
    assert.equal(r.ok, true);
  });

  test("Bearer 大小写不敏感", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    for (const scheme of ["Bearer", "bearer", "BEARER"]) {
      const r = verifyMcpRequest(reqWith({ Authorization: `${scheme} ${VALID}` }));
      assert.equal(r.ok, true, `${scheme} 应被接受`);
    }
  });

  test("错误凭证：401", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    const r = verifyMcpRequest(reqWith({ Authorization: `Bearer ${"b".repeat(28)}` }));
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.status, 401);
  });

  test("等长但内容不同的凭证：401（长度不构成旁路）", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    const sameLen = VALID.slice(0, -1) + "X";
    assert.equal(sameLen.length, VALID.length, "前提：长度相同");
    const r = verifyMcpRequest(reqWith({ Authorization: `Bearer ${sameLen}` }));
    assert.equal(r.ok, false);
  });

  test("凭证前后空格被忽略", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    const r = verifyMcpRequest(reqWith({ "X-MCP-Secret": `  ${VALID}  ` }));
    assert.equal(r.ok, true);
  });

  test("状态接口不回显密钥，只给指纹", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    const s = mcpAuthStatus();
    assert.equal(s.required, true);
    assert.equal(s.configured, true);
    assert.equal(s.tooShort, false);
    assert.ok(s.fingerprint && s.fingerprint.length === 8, "指纹应为 8 位");
    const serialized = JSON.stringify(s);
    assert.ok(!serialized.includes(VALID), "序列化结果不得包含密钥原文");
  });

  test("同一密钥指纹稳定，不同密钥指纹不同", () => {
    process.env.MCP_SHARED_SECRET = VALID;
    const a = mcpAuthStatus().fingerprint;
    const b = mcpAuthStatus().fingerprint;
    assert.equal(a, b, "同一密钥指纹应稳定，才能用于两端核对");
    process.env.MCP_SHARED_SECRET = VALID + "different";
    assert.notEqual(mcpAuthStatus().fingerprint, a);
  });
});

describe("百宝箱响应解析", () => {
  test("OpenAI 兼容形态", () => {
    assert.equal(
      parseReply({ choices: [{ message: { content: "你好" } }] }),
      "你好"
    );
    assert.equal(parseReply({ choices: [{ text: "补全式" }] }), "补全式");
  });

  test("常见自定义形态", () => {
    for (const [body, expected] of [
      [{ data: { answer: "A" } }, "A"],
      [{ data: { content: "B" } }, "B"],
      [{ output: { text: "C" } }, "C"],
      [{ result: { content: "D" } }, "D"],
      [{ answer: "E" }, "E"],
      [{ reply: "F" }, "F"],
    ] as Array<[unknown, string]>) {
      assert.equal(parseReply(body), expected, `解析失败：${JSON.stringify(body)}`);
    }
  });

  test("纯字符串直接返回", () => {
    assert.equal(parseReply("裸字符串"), "裸字符串");
  });

  test("无法识别的结构带出原始内容便于联调", () => {
    // 不能静默返回空串——那样联调时完全不知道平台返回了什么
    const out = parseReply({ weird: { nested: [1, 2, 3] } });
    assert.match(out, /未能解析平台响应/);
    assert.ok(out.includes("weird"), "应带出原始结构");
  });

  test("null 与非对象不抛错", () => {
    assert.equal(parseReply(null), "");
    assert.equal(parseReply(undefined), "");
    assert.equal(parseReply(42), "");
  });

  test("空字符串字段跳过，继续找下一个路径", () => {
    assert.equal(parseReply({ answer: "   ", content: "实际内容" }), "实际内容");
  });
});

describe("外呼字段白名单", () => {
  test("只保留允许的字段", () => {
    const out = sanitizeOutbound({
      keywords: ["RAG"],
      city: "杭州",
      limit: 10,
      // 以下都不该外传
      resume: "我叫张三，手机 13900001111",
      userId: "u_123",
      email: "a@b.com",
      radar: { hard_skill: 60 },
    });
    assert.deepEqual(Object.keys(out).sort(), ["city", "keywords", "limit"]);
  });

  test("undefined 的字段不出现在结果里", () => {
    const out = sanitizeOutbound({ keywords: ["A"], city: undefined });
    assert.ok(!("city" in out));
  });

  test("空对象返回空对象", () => {
    assert.deepEqual(sanitizeOutbound({}), {});
  });

  test("个人身份信息在任何情况下都不会通过", () => {
    // 这是合规的硬边界，用穷举的方式固化
    const pii = {
      name: "张三",
      phone: "13900001111",
      idCard: "110105199003071234",
      resumeText: "简历原文",
      transcript: "对话记录",
      userId: "u_1",
      user_id: "u_1",
      email: "a@b.com",
    };
    const out = sanitizeOutbound({ ...pii, keywords: ["RAG"] });
    for (const k of Object.keys(pii)) {
      assert.ok(!(k in out), `${k} 不应外传`);
    }
    assert.deepEqual(Object.keys(out), ["keywords"]);
  });
});
