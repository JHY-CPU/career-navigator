/**
 * 建表 DDL：职业发展知识图谱
 *
 * 数据来源声明：以下均为参赛团队参考公开行业报告与岗位描述
 * 自行构造的模拟数据，不含任何真实个人信息，仅用于演示与评测。
 */

export const GRAPH_SCHEMA = /* sql */ `
-- ── 岗位节点 ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS roles (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  family        TEXT NOT NULL,             -- 岗位族：技术|产品|数据|设计|运营|职能
  level         INTEGER NOT NULL DEFAULT 1,-- 1 初级 2 中级 3 高级 4 专家/管理
  summary       TEXT,
  demand_index  REAL NOT NULL DEFAULT 50,  -- 需求热度 0~100
  demand_trend  REAL NOT NULL DEFAULT 0,   -- 同比变化，正为增长
  salary_p25    INTEGER,                   -- 月薪四分位（元）
  salary_p50    INTEGER,
  salary_p75    INTEGER,
  ai_risk       REAL NOT NULL DEFAULT 0.3, -- AI 替代风险 0~1
  irreplaceability REAL NOT NULL DEFAULT 0.5, -- 不可替代性 0~1
  source_note   TEXT,                      -- 该条数据的构造依据
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_role_family ON roles(family, level);

-- ── 技能节点 ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS skills (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  category     TEXT NOT NULL,              -- hard|ai|data|soft|domain|tool
  dimension    TEXT NOT NULL,              -- 归属到雷达图哪一维
  summary      TEXT,
  demand_index REAL NOT NULL DEFAULT 50,
  supply_index REAL NOT NULL DEFAULT 50,   -- 供给指数，与需求做差得缺口
  half_life_months INTEGER NOT NULL DEFAULT 36, -- 技能半衰期，体现"终身学习"必要性
  ai_leverage  REAL NOT NULL DEFAULT 0.5,  -- 该技能被 AI 放大的程度
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skill_cat ON skills(category, dimension);

-- ── 岗位 ←→ 技能（带权重与前置依赖）────────────────────────
CREATE TABLE IF NOT EXISTS role_skills (
  role_id    TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  skill_id   TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  weight     REAL NOT NULL DEFAULT 1,      -- 该技能对岗位的重要度 0~1
  bar        REAL NOT NULL DEFAULT 60,     -- 岗位要求的达标分 0~100
  PRIMARY KEY (role_id, skill_id)
);

CREATE TABLE IF NOT EXISTS skill_prereqs (
  skill_id  TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  prereq_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  PRIMARY KEY (skill_id, prereq_id)
);

-- ── 岗位转换链：路径召回的图结构基础 ──────────────────────
CREATE TABLE IF NOT EXISTS role_transitions (
  from_role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  to_role_id   TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,              -- promote|lateral|pivot
  difficulty   REAL NOT NULL DEFAULT 0.5,  -- 0~1
  typical_months INTEGER NOT NULL DEFAULT 12,
  note         TEXT,
  PRIMARY KEY (from_role_id, to_role_id)
);

-- ── 学习资源 ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS courses (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  provider   TEXT NOT NULL,                -- 可汗学院|Coursera|B站|极客时间|自建 等
  kind       TEXT NOT NULL,                -- course|book|project|doc|certification
  url        TEXT,
  hours      REAL NOT NULL DEFAULT 10,
  level      TEXT NOT NULL DEFAULT 'intro',-- intro|inter|advanced
  is_free    INTEGER NOT NULL DEFAULT 1,
  rating     REAL,
  lang       TEXT NOT NULL DEFAULT 'zh',
  is_simulated INTEGER NOT NULL DEFAULT 1, -- 是否为模拟数据，前端明示
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_course_provider ON courses(provider, kind);

CREATE TABLE IF NOT EXISTS skill_courses (
  skill_id  TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  fit       REAL NOT NULL DEFAULT 0.8,     -- 匹配度 0~1
  PRIMARY KEY (skill_id, course_id)
);

-- ── 职业认证 ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS certifications (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  issuer      TEXT NOT NULL,
  role_family TEXT,
  value_index REAL NOT NULL DEFAULT 50,    -- 市场认可度 0~100
  cost_yuan   INTEGER,
  prep_hours  REAL,
  is_simulated INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

-- ── 招聘岗位样本：岗位匹配度与资源对接演示的数据源 ────────
CREATE TABLE IF NOT EXISTS job_postings (
  id           TEXT PRIMARY KEY,
  role_id      TEXT REFERENCES roles(id) ON DELETE SET NULL,
  title        TEXT NOT NULL,
  company_type TEXT NOT NULL,              -- 不存真实公司名，只存类型
  city         TEXT NOT NULL,
  salary_min   INTEGER,
  salary_max   INTEGER,
  exp_years    REAL NOT NULL DEFAULT 0,
  education    TEXT,
  skills_req   TEXT NOT NULL DEFAULT '[]', -- JSON: [skill_id]
  description  TEXT,
  is_remote    INTEGER NOT NULL DEFAULT 0,
  is_simulated INTEGER NOT NULL DEFAULT 1,
  posted_at    TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_job_role ON job_postings(role_id, city);

-- ── 第三方资源调用缓存：避免重复外呼，也便于离线演示 ──────
CREATE TABLE IF NOT EXISTS resource_cache (
  key        TEXT PRIMARY KEY,
  payload    TEXT NOT NULL,
  provider   TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  expires_at TEXT
);
`;
