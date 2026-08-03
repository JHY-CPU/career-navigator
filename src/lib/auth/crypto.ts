/**
 * 口令哈希与会话签名
 *
 * 全部用 Node 内置 crypto，不引入 bcryptjs / jose。
 * 少两个依赖 = 少两个安装失败点与供应链风险面。
 *
 * 口令用 scrypt（抗 GPU 暴破，Node 内置且为 OWASP 推荐之一），
 * 会话用 HMAC-SHA256 签名的无状态 Cookie。
 */
import {
  scrypt as scryptCb,
  randomBytes,
  timingSafeEqual,
  createHmac,
} from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number
) => Promise<Buffer>;

const KEY_LEN = 64;

/** 生成 scrypt 哈希，格式 scrypt$<saltHex>$<hashHex> */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, KEY_LEN);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

/** 恒定时间比较，避免时序侧信道 */
export async function verifyPassword(
  password: string,
  stored: string | null | undefined
): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;

  try {
    const salt = Buffer.from(parts[1], "hex");
    const expected = Buffer.from(parts[2], "hex");
    const derived = await scrypt(password, salt, expected.length);
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/** 开发期缺省值。同时是 .env.example 里的占位值，生产环境必须换掉 */
const DEV_SECRET = "dev-only-insecure-secret-change-me";

/** 太短的密钥等于没有：HMAC-SHA256 的密钥至少要有 32 字节的熵才有意义 */
const MIN_SECRET_LENGTH = 24;

function sessionSecret(): string {
  const s = process.env.SESSION_SECRET;
  const isProd = process.env.NODE_ENV === "production";

  if (!s) {
    if (isProd) throw new Error("生产环境必须设置 SESSION_SECRET");
    return DEV_SECRET;
  }

  if (isProd) {
    // 光检查「有没有设」不够。.env.example 里带的就是 DEV_SECRET，
    // 用户复制成 .env.local 后直接部署，这个值是「已设置」的，
    // 旧的判断会放行——而任何读过仓库的人都能伪造会话。
    if (s === DEV_SECRET) {
      throw new Error(
        "SESSION_SECRET 仍是 .env.example 里的示例值，生产环境拒绝启动。" +
          '请生成随机值：node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
      );
    }
    if (s.trim().length < MIN_SECRET_LENGTH) {
      throw new Error(
        `SESSION_SECRET 至少需要 ${MIN_SECRET_LENGTH} 位，当前配置过短，等同于没有签名保护。`
      );
    }
  }

  return s;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64url(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export interface SessionPayload {
  uid: string;
  /** 过期时间戳（毫秒） */
  exp: number;
}

/** 签发会话令牌：<payloadB64>.<sigB64> */
export function signSession(uid: string, ttlMs = 30 * 24 * 3600 * 1000): string {
  const payload: SessionPayload = { uid, exp: Date.now() + ttlMs };
  const body = base64url(JSON.stringify(payload));
  const sig = base64url(
    createHmac("sha256", sessionSecret()).update(body).digest()
  );
  return `${body}.${sig}`;
}

/** 校验并解出会话，失败或过期返回 null */
export function verifySession(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;

  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);

  const expectedSig = createHmac("sha256", sessionSecret()).update(body).digest();
  const actualSig = fromBase64url(sig);
  if (
    actualSig.length !== expectedSig.length ||
    !timingSafeEqual(actualSig, expectedSig)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(fromBase64url(body).toString()) as SessionPayload;
    if (typeof payload.uid !== "string" || typeof payload.exp !== "number") {
      return null;
    }
    if (payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
