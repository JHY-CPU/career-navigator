/**
 * MCP 端点共享密钥鉴权
 *
 * 为什么需要：/api/mcp 暴露了读取用户画像与写入任务的能力。
 * 本机演示无所谓，一旦部署到公网，任何人都能调 create_task
 * 给任意用户塞任务，也能读到别人的能力数据。
 *
 * 为什么用共享密钥而不是 OAuth：调用方是服务端（百宝箱平台的智能体、
 * 本机的 MCP 客户端），不是浏览器里的终端用户，没有授权码回跳的场景。
 * 共享密钥是这类机器对机器调用的常规做法。
 *
 * 三条设计约束：
 *   1. 用时间恒定比较，避免按字符逐位比较导致的时序侧信道
 *   2. 未配置密钥时按环境区分：开发环境放行（本机演示不用配），
 *      生产环境拒绝（防止忘配密钥就上线）
 *   3. 密钥有长度下限，太短的密钥等于没有
 */
import { timingSafeEqual, createHash } from "node:crypto";

export const MIN_SECRET_LENGTH = 16;

export type AuthResult =
  | { ok: true; mode: "verified" | "dev_open" }
  | { ok: false; status: 401 | 500; message: string };

function readSecret(): string | undefined {
  const s = process.env.MCP_SHARED_SECRET?.trim();
  return s && s.length > 0 ? s : undefined;
}

export function isMcpAuthConfigured(): boolean {
  return readSecret() !== undefined;
}

/**
 * 时间恒定比较
 *
 * timingSafeEqual 要求两个 Buffer 长度相同，否则直接抛错——
 * 而长度本身不算敏感信息，先各自做一次 SHA-256 再比较，
 * 这样长度永远一致，也不泄露真实密钥长度。
 */
function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

/**
 * 从请求里取出调用方提供的密钥
 *
 * 支持两种传法，因为不同 MCP 客户端的配置能力不一样：
 *   Authorization: Bearer <secret>   标准做法
 *   X-MCP-Secret: <secret>           某些平台只允许配自定义 header
 */
function extractProvided(request: Request): string | undefined {
  const auth = request.headers.get("authorization");
  if (auth) {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) return m[1].trim();
  }
  const custom = request.headers.get("x-mcp-secret");
  if (custom) return custom.trim();
  return undefined;
}

export function verifyMcpRequest(request: Request): AuthResult {
  const secret = readSecret();

  if (!secret) {
    // 生产环境没配密钥直接拒绝：这种情况下端点是完全敞开的，
    // 放行等于把用户数据挂在公网上
    if (process.env.NODE_ENV === "production") {
      return {
        ok: false,
        status: 500,
        message:
          "MCP 端点未配置 MCP_SHARED_SECRET，生产环境拒绝提供服务。" +
          "请设置一个至少 16 位的随机密钥后重启。",
      };
    }
    return { ok: true, mode: "dev_open" };
  }

  if (secret.length < MIN_SECRET_LENGTH) {
    return {
      ok: false,
      status: 500,
      message: `MCP_SHARED_SECRET 至少需要 ${MIN_SECRET_LENGTH} 位，当前配置过短。`,
    };
  }

  const provided = extractProvided(request);
  if (!provided) {
    return {
      ok: false,
      status: 401,
      message:
        "缺少凭证。请在请求头带上 Authorization: Bearer <MCP_SHARED_SECRET>，" +
        "或 X-MCP-Secret: <MCP_SHARED_SECRET>。",
    };
  }

  if (!safeEqual(provided, secret)) {
    return { ok: false, status: 401, message: "凭证不正确。" };
  }

  return { ok: true, mode: "verified" };
}

/** 鉴权状态，给自描述端点与部署说明页展示（不回显密钥本身） */
export function mcpAuthStatus() {
  const secret = readSecret();
  const configured = secret !== undefined;
  const tooShort = configured && secret!.length < MIN_SECRET_LENGTH;

  return {
    required: configured,
    configured,
    tooShort,
    /** 只给指纹便于核对两端是否配了同一个密钥，不泄露原文 */
    fingerprint: configured
      ? createHash("sha256").update(secret!, "utf8").digest("hex").slice(0, 8)
      : null,
    acceptedHeaders: ["Authorization: Bearer <secret>", "X-MCP-Secret: <secret>"],
    note: configured
      ? tooShort
        ? `已配置密钥但长度不足 ${MIN_SECRET_LENGTH} 位，端点会拒绝所有请求。`
        : "已启用鉴权，调用需带凭证。"
      : process.env.NODE_ENV === "production"
        ? "生产环境未配置 MCP_SHARED_SECRET，端点已停止服务。"
        : "开发环境未配置密钥，端点当前开放。部署到公网前必须配置。",
  };
}
