/**
 * 脱敏管道
 *
 * 这是隐私保护的最后一道闸门，出错会直接把用户的手机号身份证
 * 发给第三方模型。所以测的重点不是「能不能替换」，
 * 而是替换后能不能原样还原、以及已知的局限是否符合声明。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mask, unmask, totalHits, PII_KINDS_DOC } from "../src/lib/privacy/mask";

describe("PII 脱敏", () => {
  test("身份证号被替换且可还原", () => {
    const raw = "我的身份证是 11010519900307123X，请帮我看看";
    const r = mask(raw);
    assert.ok(!r.text.includes("11010519900307123X"), "原文不应残留");
    assert.equal(r.hits.id_card, 1);
    assert.equal(unmask(r.text, r.map), raw, "还原后应与原文完全一致");
  });

  test("手机号占位符保留后 4 位便于用户自己核对", () => {
    const r = mask("联系我 13912345678");
    assert.ok(!r.text.includes("13912345678"));
    assert.ok(r.text.includes("5678"), `占位符应含后 4 位，实际：${r.text}`);
    assert.equal(unmask(r.text, r.map), "联系我 13912345678");
  });

  test("邮箱与链接被替换", () => {
    const raw = "邮箱 zhang@example.com，作品在 https://my.site/portfolio";
    const r = mask(raw);
    assert.ok(!r.text.includes("zhang@example.com"));
    assert.ok(!r.text.includes("my.site"));
    assert.equal(unmask(r.text, r.map), raw);
  });

  test("同一个值出现多次共用同一占位符", () => {
    // 用映射表判断而不是正则匹配占位符文本：占位符格式是可读的中文
    // （如 [手机1·尾号5678]），不该把具体格式写进断言，
    // 否则改一下措辞测试就红了。
    const raw = "手机 13912345678，再确认一下 13912345678";
    const r = mask(raw);
    assert.equal(Object.keys(r.map).length, 1, "相同值只应产生一个占位符");
    assert.equal(r.hits.phone, 1, "命中计数按去重后的值算");
    const placeholder = Object.keys(r.map)[0];
    assert.equal(
      r.text.split(placeholder).length - 1,
      2,
      "同一个占位符应在文本里出现两次"
    );
    assert.equal(unmask(r.text, r.map), raw);
  });

  test("多类 PII 混合时全部命中并可还原", () => {
    const raw =
      "我叫李明，手机 13800001111，身份证 110105199003071234，" +
      "邮箱 li@test.com，银行卡 6222021234567890123";
    const r = mask(raw, { name: "李明" });
    assert.ok(totalHits(r.hits) >= 4, `应命中至少 4 类，实际 ${totalHits(r.hits)}`);
    assert.ok(!r.text.includes("13800001111"));
    assert.ok(!r.text.includes("李明"));
    assert.equal(unmask(r.text, r.map), raw);
  });

  test("无敏感信息时不改动文本且命中数为 0", () => {
    const raw = "我想学 RAG 和 Agent 编排，每周能投入 10 小时";
    const r = mask(raw);
    assert.equal(r.text, raw);
    assert.equal(totalHits(r.hits), 0);
    assert.deepEqual(r.map, {});
  });

  test("已知局限：未登记的姓名不会被脱敏（与页面声明一致）", () => {
    // 这是刻意保留的行为。中文姓名无法靠正则可靠识别，
    // 系统只替换档案里登记过的姓名。测试固化这个边界，
    // 防止有人以为它能识别任意姓名。
    const r = mask("我同事王芳也在学这个");
    assert.ok(r.text.includes("王芳"), "未登记的姓名不做替换");
    const doc = PII_KINDS_DOC.find((k) => k.kind === "name");
    assert.equal(doc?.reliable, false, "文档里必须标注这一项不可靠");
    assert.ok(doc?.note && doc.note.length > 10, "必须有说明局限的文字");
  });

  test("还原时映射表缺失不抛错，原样返回占位符", () => {
    // 流式输出跨 chunk 时可能拿到不完整的映射，不能因此崩掉
    const text = "手机是 [[PII:phone:9999]]";
    assert.equal(unmask(text, {}), text);
  });

  test("脱敏后的文本长度不会异常膨胀", () => {
    // 占位符太长会挤占模型上下文
    const raw = "手机 13912345678 身份证 110105199003071234 邮箱 a@b.com";
    const r = mask(raw);
    assert.ok(
      r.text.length < raw.length * 3,
      `脱敏后长度 ${r.text.length}，原文 ${raw.length}，膨胀过多`
    );
  });
});
