/** 建表 DDL：用户侧核心表（画像、路径、任务、陪伴、审计） */

export const CORE_SCHEMA = /* sql */ `
-- ── 用户与授权 ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL,
  display_name  TEXT NOT NULL,
  password_hash TEXT,                      -- demo 账号可为空
  is_demo       INTEGER NOT NULL DEFAULT 0,
  companion_persona TEXT NOT NULL DEFAULT 'coach',  -- coach|friend|mentor
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- 隐私授权记录：每一类数据用途单独留痕，可撤回
CREATE TABLE IF NOT EXISTS consents (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope      TEXT NOT NULL,                -- profile|llm_processing|third_party|analytics
  granted    INTEGER NOT NULL,
  version    TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_consents_user ON consents(user_id, scope);

-- ── 感知层：职业画像 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS profiles (
  user_id        TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  stage          TEXT,                     -- student|fresh_grad|junior|mid|senior|transition
  age_band       TEXT,                     -- 仅存区间，不存精确年龄（降低偏见风险）
  city           TEXT,
  education      TEXT,                     -- JSON: {degree, school_tier, major, grad_year}
  experience     TEXT,                     -- JSON: [{org_type, role, months, highlights}]
  interests      TEXT,                     -- JSON: RIASEC 六维 {r,i,a,s,e,c}
  constraints    TEXT,                     -- JSON: {weekly_hours, budget, relocate, ...}
  target_role_id TEXT,
  target_note    TEXT,
  raw_resume     TEXT,                     -- 用户粘贴的原文（脱敏后）
  completeness   REAL NOT NULL DEFAULT 0,  -- 0~1，画像完整度
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

-- 能力评估时间序列：雷达图与成长轨迹的数据源
CREATE TABLE IF NOT EXISTS skill_assessments (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dimension  TEXT NOT NULL,                -- 见 lib/domain/dimensions.ts
  score      REAL NOT NULL,                -- 0~100
  source     TEXT NOT NULL,                -- self|scenario|task|llm_infer
  evidence   TEXT,                         -- 该分数的依据（可解释性要求）
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assess_user_dim
  ON skill_assessments(user_id, dimension, created_at DESC);

-- 画像快照：用于「今昔对比」
CREATE TABLE IF NOT EXISTS profile_snapshots (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,
  radar       TEXT NOT NULL,               -- JSON: {dimension: score}
  match_score REAL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_snapshot_user ON profile_snapshots(user_id, created_at DESC);

-- ── 决策层：3-5 年职业路径 ────────────────────────────────
CREATE TABLE IF NOT EXISTS career_paths (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version        INTEGER NOT NULL DEFAULT 1,
  is_active      INTEGER NOT NULL DEFAULT 1,
  title          TEXT NOT NULL,
  target_role_id TEXT,
  horizon_years  INTEGER NOT NULL DEFAULT 3,
  narrative      TEXT,                     -- LLM 生成的路径叙事
  rationale      TEXT,                     -- JSON: 依据说明（用了哪些画像字段+趋势数据）
  parent_id      TEXT REFERENCES career_paths(id) ON DELETE SET NULL,
  change_reason  TEXT,                     -- 本版本相对上一版为何调整
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_path_user ON career_paths(user_id, is_active, version DESC);

CREATE TABLE IF NOT EXISTS path_phases (
  id           TEXT PRIMARY KEY,
  path_id      TEXT NOT NULL REFERENCES career_paths(id) ON DELETE CASCADE,
  seq          INTEGER NOT NULL,
  title        TEXT NOT NULL,
  start_month  INTEGER NOT NULL,           -- 相对起点的第几个月
  end_month    INTEGER NOT NULL,
  goal         TEXT NOT NULL,
  target_role_id TEXT,
  milestones   TEXT,                       -- JSON: [{title, metric}]
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_phase_path ON path_phases(path_id, seq);

CREATE TABLE IF NOT EXISTS learning_units (
  id          TEXT PRIMARY KEY,
  phase_id    TEXT NOT NULL REFERENCES path_phases(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  title       TEXT NOT NULL,
  skill_id    TEXT,
  objective   TEXT NOT NULL,
  est_hours   REAL NOT NULL DEFAULT 0,
  resources   TEXT,                        -- JSON: [{kind, title, url, provider}]
  status      TEXT NOT NULL DEFAULT 'pending',  -- pending|active|done|skipped
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_unit_phase ON learning_units(phase_id, seq);

-- ── 执行层：任务与打卡 ────────────────────────────────────
CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_id      TEXT REFERENCES learning_units(id) ON DELETE SET NULL,
  title        TEXT NOT NULL,
  detail       TEXT,
  acceptance   TEXT,                       -- 可量化验收标准
  est_hours    REAL NOT NULL DEFAULT 1,
  difficulty   INTEGER NOT NULL DEFAULT 2, -- 1~5，自适应调节依据
  due_date     TEXT,
  status       TEXT NOT NULL DEFAULT 'todo',  -- todo|doing|done|overdue|dropped
  completed_at TEXT,
  actual_hours REAL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_task_user ON tasks(user_id, status, due_date);

CREATE TABLE IF NOT EXISTS checkins (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,                -- YYYY-MM-DD
  minutes    INTEGER NOT NULL DEFAULT 0,
  mood       TEXT,                         -- 情绪信号，供陪伴层共情用
  note       TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, date)
);

-- ── 场景模拟训练 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS scenario_runs (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scenario_key TEXT NOT NULL,              -- remote_async|ai_assisted|cross_role|interview
  status       TEXT NOT NULL DEFAULT 'active',  -- active|scored|abandoned
  transcript   TEXT NOT NULL DEFAULT '[]', -- JSON: [{role, content, at}]
  turn_count   INTEGER NOT NULL DEFAULT 0,
  scores       TEXT,                       -- JSON: {dimension: score}
  feedback     TEXT,                       -- JSON: {summary, per_turn:[], rewrites:[]}
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_run_user ON scenario_runs(user_id, created_at DESC);

-- ── 反馈层：周复盘 ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS weekly_reviews (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start    TEXT NOT NULL,             -- YYYY-MM-DD（周一）
  completion    REAL NOT NULL DEFAULT 0,   -- 任务完成率 0~1
  hours         REAL NOT NULL DEFAULT 0,
  skill_delta   TEXT,                      -- JSON: {dimension: delta}
  summary       TEXT,
  adjustments   TEXT,                      -- JSON: 难度自适应调整动作
  created_at    TEXT NOT NULL,
  UNIQUE(user_id, week_start)
);

-- ── 陪伴层：对话与长期记忆 ────────────────────────────────
CREATE TABLE IF NOT EXISTS companion_messages (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL,                -- user|assistant|system
  content    TEXT NOT NULL,
  emotion    TEXT,                         -- 识别到的情绪标签
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_user ON companion_messages(user_id, created_at DESC);

-- 长期记忆：用户可查、可改、可删（数据主权要求）
CREATE TABLE IF NOT EXISTS companion_memories (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,                -- preference|fact|goal|emotion_pattern
  content    TEXT NOT NULL,
  source     TEXT,                         -- 从哪条对话提炼来的
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mem_user ON companion_memories(user_id, kind);

-- ── 审计日志：模型调用留痕，伦理面板展示 ──────────────────
CREATE TABLE IF NOT EXISTS audit_logs (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  action      TEXT NOT NULL,               -- llm_call|export|delete|consent_change|third_party
  provider    TEXT,
  model       TEXT,
  data_kinds  TEXT,                        -- JSON: 传出了哪几类数据
  pii_masked  INTEGER NOT NULL DEFAULT 1,
  tokens_in   INTEGER,
  tokens_out  INTEGER,
  latency_ms  INTEGER,
  ok          INTEGER NOT NULL DEFAULT 1,
  note        TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id, created_at DESC);
`;
