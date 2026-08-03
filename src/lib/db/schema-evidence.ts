/**
 * 成长证据链
 *
 * 系统原本只记「任务完成了」，不记「你做出了什么」。
 * 但整套论证的前提是：不可替代性来自可证明的判断力与交付。
 * 只有勾选框，这个前提就没有落地物。
 *
 * 三张表：
 *   evidence        一条证据 = 产出物 + 当时的判断 + 踩的坑
 *   evidence_links  证据挂到任务/学习单元/场景训练上，形成可追溯链条
 *   evidence_skills 证据关联的技能，用于生成「这项能力有哪些实证」
 *
 * 设计取向：证据由用户自己写。这里刻意不让 AI 代写产出描述——
 * 面试时被追问「这个是你做的吗」，AI 编的内容答不上第二层。
 * AI 只做两件事：追问引导（帮用户想清楚要写什么）、汇总成报告。
 */

export const EVIDENCE_SCHEMA = `
CREATE TABLE IF NOT EXISTS evidence (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- 一句话说明做出了什么，会成为证据报告里的条目标题
  title        TEXT NOT NULL,

  -- 证据类型：project 项目产出 / decision 关键决策 / fix 问题解决
  --          share 对外输出 / cert 认证或成果 / setback 挫折与复盘
  kind         TEXT NOT NULL,

  -- 产出物本身：做了什么、可验证的结果
  artifact     TEXT NOT NULL,
  -- 产出物链接（仓库、文档、线上地址），可空
  artifact_url TEXT,

  -- 当时面临的约束与你的取舍判断。这是最有价值的一栏——
  -- 「做了什么」容易说，「为什么这么选、排除了什么」才体现判断力
  judgment     TEXT,
  -- 踩过的坑与现在会怎么改。面试里这题几乎必问
  setback      TEXT,

  -- 可量化的结果，如「P99 从 800ms 降到 120ms」
  outcome      TEXT,

  -- 自评这条证据的说服力 1-5，用于报告里排序
  strength     INTEGER NOT NULL DEFAULT 3,

  -- 证据发生的时间（用户填，可能早于录入时间）
  happened_at  TEXT,

  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_evidence_user
  ON evidence(user_id, created_at DESC);

-- 证据与系统内对象的关联，形成「任务 → 产出 → 能力」的可追溯链
CREATE TABLE IF NOT EXISTS evidence_links (
  evidence_id  TEXT NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
  -- task / unit / scenario_run
  target_type  TEXT NOT NULL,
  target_id    TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (evidence_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_evidence_links_target
  ON evidence_links(target_type, target_id);

-- 证据支撑了哪些技能。一条证据可以同时支撑多项
CREATE TABLE IF NOT EXISTS evidence_skills (
  evidence_id  TEXT NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
  skill_id     TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  PRIMARY KEY (evidence_id, skill_id)
);

CREATE INDEX IF NOT EXISTS idx_evidence_skills_skill
  ON evidence_skills(skill_id);
`;
