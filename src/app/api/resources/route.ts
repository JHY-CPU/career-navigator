/**
 * 第三方资源对接演示：GET /api/resources?kind=courses|jobs|certs
 *
 * 合规要点在实现里而不只在文档里：
 *   - 外呼前经 sanitizeOutbound 过滤，只允许技能关键词与城市
 *   - 需 third_party 授权
 *   - 每次外呼写审计日志
 *   - 未配置远程接口时走本地样本，前端明示数据来源
 */
import { authed } from "@/lib/api/handler";
import { requireConsent, hasConsent } from "@/lib/privacy/consent";
import {
  searchCourses,
  searchJobs,
  suggestCertifications,
  integrationStatus,
} from "@/lib/integrations";
import { skillGaps } from "@/lib/domain/profile";
import { one } from "@/lib/db/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed(async (user) => {
  const status = integrationStatus();
  const granted = hasConsent(user.id, "third_party");

  const profile = one<{ target_role_id: string | null; city: string | null }>(
    `SELECT target_role_id, city FROM profiles WHERE user_id = ?`,
    user.id
  );

  // 本地样本不涉及外呼，未授权也能看；真实外呼才需要授权
  const needsConsentForRemote =
    status.courses.remoteConfigured || status.jobs.remoteConfigured;

  if (needsConsentForRemote && !granted) {
    return {
      ok: true,
      consentRequired: true,
      status,
      notice:
        "已配置真实第三方接口，但你尚未授权「对接第三方平台」。当前展示的是本地样本数据。",
      courses: [],
      jobs: [],
      certifications: suggestCertifications(user.id),
    };
  }

  if (needsConsentForRemote) requireConsent(user.id, "third_party");

  // 用技能缺口作为查询关键词——这是唯一外传的信息，不含个人身份
  const gaps = profile?.target_role_id
    ? skillGaps(user.id, profile.target_role_id).slice(0, 6)
    : [];
  const keywords = gaps.map((g) => g.skillName);

  const [courses, jobs] = await Promise.all([
    keywords.length > 0
      ? searchCourses(user.id, { keywords, limit: 10 })
      : Promise.resolve({ items: [], provider: status.courses.active, fellBack: false }),
    searchJobs(user.id, {
      roleId: profile?.target_role_id ?? undefined,
      city: profile?.city ?? undefined,
      limit: 10,
    }),
  ]);

  // 同城结果不足 3 条时补充异地岗位。
  // 只给 1 条本地岗位看不出市场全貌，而「这个岗位在别的城市有多少机会」
  // 本身就是职业决策要用的信息（用户画像里有「可否换城市」字段）。
  let jobItems = jobs.items;
  let supplementedFromOtherCities = 0;
  if (jobItems.length < 3 && profile?.target_role_id) {
    const wider = await searchJobs(user.id, {
      roleId: profile.target_role_id,
      limit: 12,
    });
    const seen = new Set(jobItems.map((j) => j.id));
    const extra = wider.items.filter((j) => !seen.has(j.id));
    supplementedFromOtherCities = extra.length;
    jobItems = [...jobItems, ...extra];
  }

  return {
    ok: true,
    consentRequired: false,
    status,
    outboundFields: ["技能关键词", "城市"],
    queryKeywords: keywords,
    courses: courses.items,
    coursesProvider: courses.provider,
    coursesFellBack: courses.fellBack,
    jobs: jobItems,
    jobsProvider: jobs.provider,
    jobsFellBack: jobs.fellBack,
    userCity: profile?.city ?? null,
    supplementedFromOtherCities,
    certifications: suggestCertifications(user.id),
    notice:
      "外呼时只传技能关键词与城市，不传姓名、手机号、简历原文。每次调用都记入审计日志，可在「隐私与伦理」页查看。",
  };
});
