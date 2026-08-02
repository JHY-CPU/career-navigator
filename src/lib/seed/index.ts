/**
 * 种子数据写入
 *
 * 幂等：用 INSERT OR REPLACE / OR IGNORE，重复执行不会产生脏数据，
 * 也不会覆盖用户自己产生的画像与任务。
 */
import { run, one, tx, newId, nowIso } from "@/lib/db/query";
import { ROLE_SEEDS } from "./roles";
import { SKILL_SEEDS } from "./skills";
import {
  ROLE_SKILL_SEEDS,
  SKILL_PREREQ_SEEDS,
  TRANSITION_SEEDS,
} from "./relations";
import { PERSONA_SEEDS } from "./personas";
import { COURSE_SEEDS } from "./courses";
import { CERT_SEEDS, JOB_SEEDS } from "./jobs";
import { DIMENSION_KEYS } from "@/lib/domain/dimensions";

export interface SeedReport {
  roles: number;
  skills: number;
  roleSkills: number;
  prereqs: number;
  transitions: number;
  courses: number;
  skillCourses: number;
  certifications: number;
  jobs: number;
  personas: number;
  skipped: boolean;
}

function seedGraph(): Omit<SeedReport, "personas" | "skipped"> {
  const ts = nowIso();

  for (const r of ROLE_SEEDS) {
    run(
      `INSERT OR REPLACE INTO roles
        (id, name, family, level, summary, demand_index, demand_trend,
         salary_p25, salary_p50, salary_p75, ai_risk, irreplaceability,
         source_note, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      r.id, r.name, r.family, r.level, r.summary, r.demand_index,
      r.demand_trend, r.salary_p25, r.salary_p50, r.salary_p75,
      r.ai_risk, r.irreplaceability, r.source_note, ts
    );
  }

  for (const s of SKILL_SEEDS) {
    run(
      `INSERT OR REPLACE INTO skills
        (id, name, category, dimension, summary, demand_index, supply_index,
         half_life_months, ai_leverage, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      s.id, s.name, s.category, s.dimension, s.summary, s.demand_index,
      s.supply_index, s.half_life_months, s.ai_leverage, ts
    );
  }

  for (const [roleId, skillId, weight, bar] of ROLE_SKILL_SEEDS) {
    run(
      `INSERT OR REPLACE INTO role_skills (role_id, skill_id, weight, bar)
       VALUES (?,?,?,?)`,
      roleId, skillId, weight, bar
    );
  }

  for (const [skillId, prereqId] of SKILL_PREREQ_SEEDS) {
    run(
      `INSERT OR IGNORE INTO skill_prereqs (skill_id, prereq_id) VALUES (?,?)`,
      skillId, prereqId
    );
  }

  for (const [from, to, kind, difficulty, months, note] of TRANSITION_SEEDS) {
    run(
      `INSERT OR REPLACE INTO role_transitions
        (from_role_id, to_role_id, kind, difficulty, typical_months, note)
       VALUES (?,?,?,?,?,?)`,
      from, to, kind, difficulty, months, note
    );
  }

  // ── 学习资源 ────────────────────────────────────────────
  let skillCourseCount = 0;
  for (const c of COURSE_SEEDS) {
    // 有真实 url 的标为非模拟，其余明示为模拟条目
    const simulated = c.url.trim() === "" ? 1 : 0;
    run(
      `INSERT OR REPLACE INTO courses
        (id, title, provider, kind, url, hours, level, is_free, rating,
         lang, is_simulated, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      c.id, c.title, c.provider, c.kind, c.url, c.hours, c.level,
      c.is_free ? 1 : 0, c.rating, c.lang, simulated, ts
    );
    for (const [skillId, fit] of c.skills) {
      run(
        `INSERT OR REPLACE INTO skill_courses (skill_id, course_id, fit)
         VALUES (?,?,?)`,
        skillId, c.id, fit
      );
      skillCourseCount++;
    }
  }

  // ── 职业认证 ────────────────────────────────────────────
  for (const c of CERT_SEEDS) {
    run(
      `INSERT OR REPLACE INTO certifications
        (id, name, issuer, role_family, value_index, cost_yuan, prep_hours,
         is_simulated, created_at)
       VALUES (?,?,?,?,?,?,?,1,?)`,
      c.id, c.name, c.issuer, c.role_family, c.value_index,
      c.cost_yuan, c.prep_hours, ts
    );
  }

  // ── 招聘岗位样本 ────────────────────────────────────────
  const now = Date.now();
  for (const j of JOB_SEEDS) {
    const posted = new Date(now - j.days_ago * 86400_000).toISOString();
    run(
      `INSERT OR REPLACE INTO job_postings
        (id, role_id, title, company_type, city, salary_min, salary_max,
         exp_years, education, skills_req, description, is_remote,
         is_simulated, posted_at, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
      j.id, j.role_id, j.title, j.company_type, j.city, j.salary_min,
      j.salary_max, j.exp_years, j.education, JSON.stringify(j.skills_req),
      j.description, j.is_remote ? 1 : 0, posted, ts
    );
  }

  return {
    roles: ROLE_SEEDS.length,
    skills: SKILL_SEEDS.length,
    roleSkills: ROLE_SKILL_SEEDS.length,
    prereqs: SKILL_PREREQ_SEEDS.length,
    transitions: TRANSITION_SEEDS.length,
    courses: COURSE_SEEDS.length,
    skillCourses: skillCourseCount,
    certifications: CERT_SEEDS.length,
    jobs: JOB_SEEDS.length,
  };
}

function seedPersonas(): number {
  const ts = nowIso();
  let created = 0;

  for (const p of PERSONA_SEEDS) {
    const existing = one<{ id: string }>(
      `SELECT id FROM users WHERE email = ?`,
      p.email
    );
    // 已存在则跳过，避免覆盖演示过程中产生的数据
    if (existing) continue;

    const uid = `demo_${p.key}`;
    run(
      `INSERT INTO users
        (id, email, display_name, password_hash, is_demo,
         companion_persona, created_at, updated_at)
       VALUES (?,?,?,NULL,1,?,?,?)`,
      uid, p.email, p.displayName, p.companionPersona, ts, ts
    );

    run(
      `INSERT INTO profiles
        (user_id, stage, age_band, city, education, experience, interests,
         constraints, target_role_id, target_note, raw_resume,
         completeness, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      uid, p.stage, p.ageBand, p.city,
      JSON.stringify(p.education), JSON.stringify(p.experience),
      JSON.stringify(p.interests), JSON.stringify(p.constraints),
      p.targetRoleId, p.targetNote, p.rawResume, 0.9, ts, ts
    );

    // 各维度初始评估
    for (const dim of DIMENSION_KEYS) {
      run(
        `INSERT INTO skill_assessments
          (id, user_id, dimension, score, source, evidence, created_at)
         VALUES (?,?,?,?,?,?,?)`,
        newId("as"), uid, dim, p.radar[dim], "self",
        "演示人设初始值（来自问卷自评与经历推断）", ts
      );
    }

    // 技能级自评
    //
    // 刻意把评估时间往前挪：真实用户的技能自评是过去某个时点做的，
    // 不是「此刻」。这样技能半衰期衰减才有东西可算，
    // 也才能演示「学过的东西会过时」这个终身学习的核心前提。
    const now = Date.now();
    for (const [skillId, score] of p.skills) {
      const backdated = new Date(
        now - (p.skillAssessedMonthsAgo ?? 8) * 30 * 86400_000
      ).toISOString();
      run(
        `INSERT INTO skill_assessments
          (id, user_id, dimension, score, source, evidence, created_at)
         VALUES (?,?,?,?,?,?,?)`,
        newId("as"), uid, `skill:${skillId}`, score, "self",
        "演示人设技能自评", backdated
      );
    }

    // 初始快照，供「今昔对比」有基线
    run(
      `INSERT INTO profile_snapshots (id, user_id, label, radar, created_at)
       VALUES (?,?,?,?,?)`,
      newId("snap"), uid, "初始画像", JSON.stringify(p.radar), ts
    );

    // 默认授权：演示账号预授权，真实注册用户需自己勾选
    for (const scope of ["profile", "llm_processing", "analytics"]) {
      run(
        `INSERT INTO consents (id, user_id, scope, granted, version, created_at)
         VALUES (?,?,?,1,'v1',?)`,
        newId("cs"), uid, scope, ts
      );
    }

    created++;
  }

  return created;
}

/** 执行全部种子写入。已有图谱数据时跳过图谱部分 */
export function seedAll(force = false): SeedReport {
  return tx(() => {
    const roleCount =
      one<{ c: number }>(`SELECT COUNT(*) AS c FROM roles`)?.c ?? 0;

    if (roleCount > 0 && !force) {
      const personas = seedPersonas();
      return {
        roles: 0, skills: 0, roleSkills: 0, prereqs: 0, transitions: 0,
        courses: 0, skillCourses: 0, certifications: 0, jobs: 0,
        personas, skipped: true,
      };
    }

    const graph = seedGraph();
    const personas = seedPersonas();
    return { ...graph, personas, skipped: false };
  });
}
