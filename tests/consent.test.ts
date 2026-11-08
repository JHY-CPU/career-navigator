/**
 * 隐私授权闸门
 *
 * 「未授权就不调用第三方模型」这条规则是硬拦截，不是提示文案。
 * 所以这里既测抛错，也测撤回之后确实重新变成未授权——
 * 撤回无效等于用户没有撤回权。
 *
 * 用内存库（npm test 已设 DATABASE_PATH=:memory:），不碰开发数据。
 */
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { ensureDb } from "../src/lib/db/migrate";
import { run, nowIso, newId } from "../src/lib/db/query";
import {
  CONSENT_SCOPES,
  CONSENT_VERSION,
  ConsentRequiredError,
  getConsents,
  hasConsent,
  requireConsent,
  setConsent,
  consentHistory,
  type ConsentScope,
} from "../src/lib/privacy/consent";

const USER_ID = "u_consent_test";

before(() => {
  ensureDb();
  run(
    `INSERT OR REPLACE INTO users
       (id, email, display_name, password_hash, is_demo, companion_persona, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    USER_ID,
    "consent.test@example.com",
    "授权测试用户",
    null,
    1,
    "coach",
    nowIso(),
    nowIso()
  );
});

describe("隐私授权闸门", () => {
  test("未授权时 requireConsent 抛出 ConsentRequiredError 并带出 scope", () => {
    assert.throws(
      () => requireConsent(USER_ID, "llm_processing"),
      (err: unknown) => {
        assert.ok(err instanceof ConsentRequiredError, "应抛 ConsentRequiredError");
        assert.equal(err.scope, "llm_processing");
        // 提示必须说清后果，而不是「无权限」这种没信息量的文案
        assert.match(err.message, /授权/);
        return true;
      }
    );
  });

  test("授权后通过，且 getConsents 反映该状态", () => {
    setConsent(USER_ID, "profile", true);
    assert.doesNotThrow(() => requireConsent(USER_ID, "profile"));
    assert.equal(hasConsent(USER_ID, "profile"), true);
    assert.equal(getConsents(USER_ID).profile, true);
  });

  test("各 scope 互不影响：授权 profile 不等于授权 llm_processing", () => {
    // profile 已在上一条授权
    assert.equal(hasConsent(USER_ID, "profile"), true);
    assert.equal(hasConsent(USER_ID, "llm_processing"), false);
    assert.throws(() => requireConsent(USER_ID, "llm_processing"), ConsentRequiredError);
  });

  test("撤回后重新变成未授权（取每个 scope 的最新表态）", () => {
    const scope: ConsentScope = "analytics";
    setConsent(USER_ID, scope, true);
    assert.equal(hasConsent(USER_ID, scope), true);

    // 直接用 SQL 写入一条更晚的表态，避免两次写入落在同一毫秒时
    // 依赖 id 决胜键带来的不确定性
    run(
      `INSERT INTO consents (id, user_id, scope, granted, version, created_at)
       VALUES (?,?,?,?,?,?)`,
      newId("cs"),
      USER_ID,
      scope,
      0,
      CONSENT_VERSION,
      new Date(Date.now() + 1_000).toISOString()
    );

    assert.equal(hasConsent(USER_ID, scope), false, "撤回后不应再判为已授权");
    assert.throws(() => requireConsent(USER_ID, scope), ConsentRequiredError);
  });

  test("授权历史是追加而非覆盖，撤回记录仍可追溯", () => {
    const history = consentHistory(USER_ID);
    const analyticsRows = history.filter((r) => r.scope === "analytics");
    assert.ok(analyticsRows.length >= 2, `应保留两条 analytics 记录，实际 ${analyticsRows.length}`);
    assert.ok(
      analyticsRows.some((r) => r.granted === 1) && analyticsRows.some((r) => r.granted === 0),
      "授权与撤回两条记录都应留痕"
    );
    assert.ok(
      analyticsRows.every((r) => r.version === CONSENT_VERSION),
      "每条记录都应带授权条款版本号"
    );
  });

  test("未采集的 scope 不会被误判为已授权", () => {
    for (const scope of Object.keys(CONSENT_SCOPES) as ConsentScope[]) {
      if (scope === "profile" || scope === "analytics") continue;
      assert.equal(hasConsent(USER_ID, scope), false, `${scope} 默认应为未授权`);
    }
  });

  test("授权声明具备 required 标记，界面据此区分必选与可选", () => {
    assert.equal(CONSENT_SCOPES.profile.required, true);
    assert.equal(CONSENT_SCOPES.llm_processing.required, false);
    assert.equal(CONSENT_SCOPES.third_party.required, false);
    assert.equal(CONSENT_SCOPES.analytics.required, false);
    for (const scope of Object.values(CONSENT_SCOPES)) {
      assert.ok(scope.label.length > 0 && scope.consequence.length > 0, "每个 scope 都要有标签与后果说明");
    }
  });
});
