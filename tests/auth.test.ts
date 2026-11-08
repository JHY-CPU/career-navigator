/**
 * 口令哈希与会话签名
 *
 * 这两处出错等于账号可被直接接管：口令哈希可逆、会话可伪造、
 * 过期不生效，任何一条都是致命的。所以覆盖的重点是「错误输入必须失败」，
 * 而不只是「正确输入能通过」。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  verifyPassword,
  signSession,
  verifySession,
} from "../src/lib/auth/crypto";

const PASSWORD = "correct horse battery staple";

describe("口令哈希", () => {
  test("哈希结果不含明文，且是 scrypt$salt$hash 三段式", async () => {
    const stored = await hashPassword(PASSWORD);
    assert.ok(!stored.includes(PASSWORD), "哈希里不应出现明文口令");
    const parts = stored.split("$");
    assert.equal(parts.length, 3, `哈希格式应为三段，实际：${stored}`);
    assert.equal(parts[0], "scrypt");
    assert.match(parts[1], /^[0-9a-f]{32}$/, "16 字节盐应转成 32 位十六进制");
    assert.equal(parts[2].length, 128, "64 字节派生密钥应转成 128 位十六进制");
  });

  test("同一口令两次哈希不相同（随机盐）", async () => {
    const a = await hashPassword(PASSWORD);
    const b = await hashPassword(PASSWORD);
    assert.notEqual(a, b, "相同口令必须得到不同哈希，否则说明漏了加盐");
    // 但不能因此验不过
    assert.equal(await verifyPassword(PASSWORD, a), true);
    assert.equal(await verifyPassword(PASSWORD, b), true);
  });

  test("正确口令通过，错误口令不通过", async () => {
    const stored = await hashPassword(PASSWORD);
    assert.equal(await verifyPassword(PASSWORD, stored), true);
    assert.equal(await verifyPassword(`${PASSWORD} `, stored), false, "尾随空格应判为不同口令");
    assert.equal(await verifyPassword("Correct Horse Battery Staple", stored), false, "大小写敏感");
    assert.equal(await verifyPassword("", stored), false);
  });

  test("空值或格式损坏的哈希一律拒绝，不抛异常", async () => {
    assert.equal(await verifyPassword(PASSWORD, null), false);
    assert.equal(await verifyPassword(PASSWORD, undefined), false);
    assert.equal(await verifyPassword(PASSWORD, ""), false);
    // 演示账号 password_hash 可能为空
    assert.equal(await verifyPassword(PASSWORD, "not-a-scrypt-hash"), false);
    assert.equal(await verifyPassword(PASSWORD, "bcrypt$aa$bb"), false, "算法名不符应拒绝");
    assert.equal(await verifyPassword(PASSWORD, "scrypt$aa$bb$cc"), false, "段数过多应拒绝");
  });
});

describe("会话签名", () => {
  test("正常签发后可验签，能取回 uid", () => {
    const token = signSession("u_test_1");
    assert.match(token, /^[^.]+\./, "令牌应为 payload.sig 两段");

    const payload = verifySession(token);
    assert.ok(payload, "有效令牌不应验签失败");
    assert.equal(payload.uid, "u_test_1");
    assert.ok(payload.exp > Date.now(), "过期时间应在未来");
  });

  test("自定义有效期生效", () => {
    const token = signSession("u_test_2", 60_000);
    const payload = verifySession(token);
    assert.ok(payload);
    const delta = payload.exp - Date.now();
    assert.ok(delta > 50_000 && delta <= 60_000, `有效期应约为 60 秒，实际 ${delta}ms`);
  });

  test("签名被篡改则验签失败", () => {
    const token = signSession("u_test_3");
    const [body, sig] = token.split(".");
    // 改签名的最后一个字符
    const lastChar = sig.slice(-1);
    const tamperedSig = sig.slice(0, -1) + (lastChar === "A" ? "B" : "A");
    assert.equal(verifySession(`${body}.${tamperedSig}`), null);

    // 改 payload（换个 uid），签名对不上
    const forgedBody = Buffer.from(
      JSON.stringify({ uid: "u_attacker", exp: Date.now() + 60_000 })
    )
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    assert.equal(verifySession(`${forgedBody}.${sig}`), null);
  });

  test("过期令牌验签失败", () => {
    // 负数有效期 = 签发即过期
    const expired = signSession("u_test_4", -1_000);
    assert.equal(verifySession(expired), null, "过期令牌必须拒绝");
  });

  test("空值、无点号、非法 base64 一律返回 null，不抛异常", () => {
    assert.equal(verifySession(undefined), null);
    assert.equal(verifySession(""), null);
    assert.equal(verifySession("no-dot-here"), null);
    assert.equal(verifySession(".sigonly"), null);
    const token = signSession("u_test_5");
    const [body] = token.split(".");
    // 签名段不是合法 base64url 时长度对不上，也应安全返回 null
    assert.equal(verifySession(`${body}.!!!`), null);
  });
});
