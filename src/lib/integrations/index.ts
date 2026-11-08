/**
 * 资源对接实现
 *
 * 本地样本 provider 永远可用；远程 provider 只在配了环境变量时启用。
 * 两者返回同一种结构，前端按 source 字段标注数据来源，不含糊。
 */
import { all, one, run, newId, nowIso, parseJson } from "@/lib/db/query";
import { currentSkills } from "@/lib/domain/profile";
import type {
  CourseProvider,
  CourseQuery,
  CourseResult,
  JobProvider,
  JobQuery,
  JobResult,
} from "./types";
import { sanitizeOutbound } from "./types";

// ── 本地样本：课程 ──────────────────────────────────────────
class LocalCourseProvider implements CourseProvider {
  readonly name = "本地样本库";
  isConfigured() {
    return true;
  }

  async search(query: CourseQuery): Promise<CourseResult[]> {
    const limit = query.limit ?? 12;
    if (query.keywords.length === 0) return [];

    // 关键词匹配技能名或课程标题
    const likes = query.keywords.map(() => `(s.name LIKE ? OR c.title LIKE ?)`);
    const params: string[] = [];
    for (const k of query.keywords) {
      params.push(`%${k}%`, `%${k}%`);
    }

    const rows = all<{
      id: string;
      title: string;
      provider: string;
      kind: string;
      url: string | null;
      hours: number;
      level: string;
      is_free: number;
      rating: number | null;
      is_simulated: number;
      fit: number;
    }>(
      `SELECT c.id, c.title, c.provider, c.kind, c.url, c.hours,
              c.level, c.is_free, c.rating, c.is_simulated,
              MAX(sc.fit) AS fit
       FROM courses c
       LEFT JOIN skill_courses sc ON sc.course_id = c.id
       LEFT JOIN skills s ON s.id = sc.skill_id
       WHERE (${likes.join(" OR ")})
         ${query.freeOnly ? "AND c.is_free = 1" : ""}
         ${query.lang ? "AND c.lang = ?" : ""}
       GROUP BY c.id
       ORDER BY fit DESC, c.rating DESC
       LIMIT ?`,
      ...params,
      ...(query.lang ? [query.lang] : []),
      limit
    );

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      provider: r.provider,
      kind: r.kind,
      url: r.url ?? "",
      hours: r.hours,
      level: r.level,
      isFree: r.is_free === 1,
      rating: r.rating,
      source: "local" as const,
      isSimulated: r.is_simulated === 1,
    }));
  }
}

// ── 远程：课程 ──────────────────────────────────────────────
/**
 * 通用 REST 课程接口适配
 *
 * 没有指定某一家平台，因为各平台 API 形态差异大且多数需要商务合作。
 * 这里定义一个通用契约：配置 COURSE_API_URL 后，系统会 GET
 * `${url}?keywords=a,b&limit=n`，期望返回 { items: [...] }。
 * 换任何一家平台只需在其前面加一层字段映射，不用改业务代码。
 */
class RemoteCourseProvider implements CourseProvider {
  readonly name = process.env.COURSE_API_NAME ?? "远程课程接口";

  isConfigured() {
    return Boolean(process.env.COURSE_API_URL);
  }

  async search(query: CourseQuery): Promise<CourseResult[]> {
    const base = process.env.COURSE_API_URL!;
    const safe = sanitizeOutbound(query as unknown as Record<string, unknown>);
    const url = new URL(base);
    for (const [k, v] of Object.entries(safe)) {
      url.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    if (process.env.COURSE_API_KEY) {
      headers.Authorization = `Bearer ${process.env.COURSE_API_KEY}`;
    }

    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`课程接口返回 ${res.status}`);

    const data = (await res.json()) as {
      items?: Array<Record<string, unknown>>;
    };

    return (data.items ?? []).map((it, i) => ({
      id: String(it.id ?? `remote_${i}`),
      title: String(it.title ?? "未命名"),
      provider: String(it.provider ?? this.name),
      kind: String(it.kind ?? "course"),
      url: String(it.url ?? ""),
      hours: Number(it.hours ?? 0),
      level: String(it.level ?? "intro"),
      isFree: Boolean(it.isFree ?? it.is_free ?? false),
      rating: it.rating === undefined ? null : Number(it.rating),
      source: "remote" as const,
      isSimulated: false,
    }));
  }
}

// ── 本地样本：岗位 ──────────────────────────────────────────
class LocalJobProvider implements JobProvider {
  readonly name = "本地样本库";
  isConfigured() {
    return true;
  }

  async search(query: JobQuery): Promise<JobResult[]> {
    const limit = query.limit ?? 12;
    const conds: string[] = ["1=1"];
    const params: Array<string | number> = [];

    if (query.roleId) {
      conds.push("j.role_id = ?");
      params.push(query.roleId);
    }
    if (query.city && query.city !== "不限") {
      conds.push("(j.city = ? OR j.city = '不限')");
      params.push(query.city);
    }
    if (query.remoteOnly) conds.push("j.is_remote = 1");

    const rows = all<{
      id: string;
      title: string;
      company_type: string;
      city: string;
      salary_min: number | null;
      salary_max: number | null;
      exp_years: number;
      education: string | null;
      skills_req: string;
      description: string | null;
      is_remote: number;
      is_simulated: number;
      posted_at: string;
    }>(
      `SELECT j.id, j.title, j.company_type, j.city, j.salary_min, j.salary_max,
              j.exp_years, j.education, j.skills_req, j.description,
              j.is_remote, j.is_simulated, j.posted_at
       FROM job_postings j
       WHERE ${conds.join(" AND ")}
       ORDER BY j.posted_at DESC
       LIMIT ?`,
      ...params,
      limit
    );

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      companyType: r.company_type,
      city: r.city,
      salaryMin: r.salary_min,
      salaryMax: r.salary_max,
      expYears: r.exp_years,
      education: r.education,
      skillsRequired: parseJson<string[]>(r.skills_req, []),
      description: r.description ?? "",
      isRemote: r.is_remote === 1,
      postedAt: r.posted_at,
      source: "local" as const,
      isSimulated: r.is_simulated === 1,
    }));
  }
}

class RemoteJobProvider implements JobProvider {
  readonly name = process.env.JOB_API_NAME ?? "远程招聘接口";

  isConfigured() {
    return Boolean(process.env.JOB_API_URL);
  }

  async search(query: JobQuery): Promise<JobResult[]> {
    const safe = sanitizeOutbound(query as unknown as Record<string, unknown>);
    const url = new URL(process.env.JOB_API_URL!);
    for (const [k, v] of Object.entries(safe)) {
      url.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    if (process.env.JOB_API_KEY) {
      headers.Authorization = `Bearer ${process.env.JOB_API_KEY}`;
    }

    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`招聘接口返回 ${res.status}`);

    const data = (await res.json()) as {
      items?: Array<Record<string, unknown>>;
    };

    return (data.items ?? []).map((it, i) => ({
      id: String(it.id ?? `remote_${i}`),
      title: String(it.title ?? "未命名"),
      companyType: String(it.companyType ?? it.company_type ?? "未标注"),
      city: String(it.city ?? "不限"),
      salaryMin: it.salaryMin === undefined ? null : Number(it.salaryMin),
      salaryMax: it.salaryMax === undefined ? null : Number(it.salaryMax),
      expYears: Number(it.expYears ?? it.exp_years ?? 0),
      education: it.education === undefined ? null : String(it.education),
      skillsRequired: Array.isArray(it.skillsRequired)
        ? (it.skillsRequired as string[])
        : [],
      description: String(it.description ?? ""),
      isRemote: Boolean(it.isRemote ?? it.is_remote ?? false),
      postedAt: String(it.postedAt ?? it.posted_at ?? nowIso()),
      source: "remote" as const,
      isSimulated: false,
    }));
  }
}

// ── 对外入口 ────────────────────────────────────────────────
const localCourses = new LocalCourseProvider();
const remoteCourses = new RemoteCourseProvider();
const localJobs = new LocalJobProvider();
const remoteJobs = new RemoteJobProvider();

export interface IntegrationStatus {
  courses: { active: string; remoteConfigured: boolean };
  jobs: { active: string; remoteConfigured: boolean };
}

export function integrationStatus(): IntegrationStatus {
  return {
    courses: {
      active: remoteCourses.isConfigured() ? remoteCourses.name : localCourses.name,
      remoteConfigured: remoteCourses.isConfigured(),
    },
    jobs: {
      active: remoteJobs.isConfigured() ? remoteJobs.name : localJobs.name,
      remoteConfigured: remoteJobs.isConfigured(),
    },
  };
}

function logOutbound(
  userId: string,
  provider: string,
  action: string,
  payload: unknown,
  ok: boolean,
  note?: string
) {
  try {
    run(
      `INSERT INTO audit_logs
        (id, user_id, action, provider, model, data_kinds, pii_masked,
         latency_ms, ok, note, created_at)
       VALUES (?,?,?,?,NULL,?,1,NULL,?,?,?)`,
      newId("log"),
      userId,
      action,
      provider,
      JSON.stringify(Object.keys(payload as object)),
      ok ? 1 : 0,
      note ?? null,
      nowIso()
    );
  } catch {
    // 审计写失败不阻断业务
  }
}

export async function searchCourses(
  userId: string,
  query: CourseQuery
): Promise<{ items: CourseResult[]; provider: string; fellBack: boolean }> {
  const safe = sanitizeOutbound(query as unknown as Record<string, unknown>);

  if (remoteCourses.isConfigured()) {
    try {
      const items = await remoteCourses.search(query);
      logOutbound(userId, remoteCourses.name, "third_party", safe, true);
      return { items, provider: remoteCourses.name, fellBack: false };
    } catch (err) {
      logOutbound(
        userId,
        remoteCourses.name,
        "third_party",
        safe,
        false,
        err instanceof Error ? err.message.slice(0, 200) : "未知错误"
      );
      // 远程失败降级到本地，演示不中断
      const items = await localCourses.search(query);
      return { items, provider: localCourses.name, fellBack: true };
    }
  }

  const items = await localCourses.search(query);
  return { items, provider: localCourses.name, fellBack: false };
}

/** 岗位搜索并计算匹配度与缺失技能 */
export async function searchJobs(
  userId: string,
  query: JobQuery
): Promise<{ items: JobResult[]; provider: string; fellBack: boolean }> {
  const safe = sanitizeOutbound(query as unknown as Record<string, unknown>);
  let items: JobResult[];
  let provider: string;
  let fellBack = false;

  if (remoteJobs.isConfigured()) {
    try {
      items = await remoteJobs.search(query);
      provider = remoteJobs.name;
      logOutbound(userId, provider, "third_party", safe, true);
    } catch (err) {
      logOutbound(
        userId,
        remoteJobs.name,
        "third_party",
        safe,
        false,
        err instanceof Error ? err.message.slice(0, 200) : "未知错误"
      );
      items = await localJobs.search(query);
      provider = localJobs.name;
      fellBack = true;
    }
  } else {
    items = await localJobs.search(query);
    provider = localJobs.name;
  }

  // 匹配度在本地算，不外传用户技能数据
  const mine = currentSkills(userId);
  const skillNames = new Map(
    all<{ id: string; name: string }>(`SELECT id, name FROM skills`).map((s) => [
      s.id,
      s.name,
    ])
  );

  // 匹配度用部分计分而非「≥60 才算达标」的二元判定。
  // 二元判定下 48/60 和 8/60 都记 0 分，把「差一点」和「差很远」
  // 混为一谈，目标岗位常年显示 0%，既不准也没信息量。
  const BAR = 60;
  for (const job of items) {
    if (job.skillsRequired.length === 0) continue;
    let sum = 0;
    const missing: Array<{ name: string; score: number }> = [];
    for (const sid of job.skillsRequired) {
      const score = mine[sid] ?? 0;
      sum += Math.min(1, score / BAR);
      if (score < BAR) {
        missing.push({ name: skillNames.get(sid) ?? sid, score });
      }
    }
    job.matchScore = Math.round((sum / job.skillsRequired.length) * 100);
    // 差距大的排前面，让人知道先补哪个
    missing.sort((a, b) => a.score - b.score);
    job.missingSkills = missing.map(
      (m) => `${m.name}（${m.score}/${BAR}）`
    );
  }

  items.sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0));

  return { items, provider, fellBack };
}

/** 给用户的目标岗位推荐认证 */
export function suggestCertifications(userId: string) {
  const family = one<{ family: string }>(
    `SELECT r.family FROM profiles p
     JOIN roles r ON r.id = p.target_role_id
     WHERE p.user_id = ?`,
    userId
  )?.family;

  return all<{
    id: string;
    name: string;
    issuer: string;
    value_index: number;
    cost_yuan: number | null;
    prep_hours: number | null;
    is_simulated: number;
  }>(
    `SELECT id, name, issuer, value_index, cost_yuan, prep_hours, is_simulated
     FROM certifications
     WHERE ? IS NULL OR role_family = ?
     ORDER BY value_index DESC LIMIT 5`,
    family ?? null,
    family ?? null
  ).map((c) => ({
    id: c.id,
    name: c.name,
    issuer: c.issuer,
    valueIndex: c.value_index,
    costYuan: c.cost_yuan,
    prepHours: c.prep_hours,
    isSimulated: c.is_simulated === 1,
  }));
}
