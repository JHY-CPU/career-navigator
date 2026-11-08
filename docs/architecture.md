# 架构说明

> 面向维护者的系统全貌。所有描述以当前代码为准，不做未实现功能的承诺。

## 1. 技术栈

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 框架 | Next.js 16（App Router） | 前后端同仓，`app/` 下页面与 Route Handler 共用一套部署产物 |
| 语言 | TypeScript（`strict: true`） | 无 `any` 兜底；外部输入一律过 zod |
| 样式 | Tailwind CSS v4 | 深色主题，组件手写在 `components/` |
| 图表 | ECharts 6 + echarts-for-react | 雷达图、散点图，均带无障碍数据表 |
| 数据库 | `node:sqlite`（Node 22 内置） | 零原生编译依赖，见 §6 |
| 大模型 | DeepSeek / 通义千问 / 百灵（OpenAI 兼容）+ Mock 兜底 | 缺 Key 自动降级，界面明示 |
| 认证 | Node 内置 `crypto` | scrypt 口令哈希 + HMAC-SHA256 签名 Cookie |
| 测试 | Node 内置 `node:test` + `tsx` | 无 Jest/Vitest 依赖 |

## 2. 目录 / 模块地图

```
src/
  app/
    page.tsx              首页（演示人设 + 登录入口）
    register/page.tsx     注册
    onboarding/page.tsx   6 步画像向导
    (app)/                登录后页面，共享左侧导航
      profile dashboard trends path scenarios tasks resources growth review
      companion ethics evidence
    api/                  Route Handler（见 docs/api.md）
    layout.tsx            全局布局与主题
  components/
    charts/               ECharts 封装 + 无障碍包装（aria-label / 数据表 / 展开按钮）
    onboarding/           向导分步表单与类型
    path/                 路径时间线
    shell/                导航与占位组件
    ui/                   form.tsx / primitives.tsx 基础组件
  lib/
    api/handler.ts        Route Handler 统一封装：鉴权、校验、错误转状态码
    auth/                 crypto.ts（scrypt/HMAC）、session.ts（Cookie 读写）
    db/                   client.ts（连接）、migrate.ts（DDL 幂等）、query.ts（薄查询层）、
                          latest.ts（每组取最新一行的子查询）、schema-*.ts
    domain/               业务规则：画像、趋势、路径生成/重规划、任务节奏、场景、
                          陪伴对话、复盘、证据
    ethics/               bias-check.ts（偏见自检）、data-rights.ts（导出/删除）
    integrations/         第三方课程与岗位对接（远程接口 / 本地样本同构）
    llm/                  提供方注册、OpenAI 兼容实现、结构化输出、审计封装、Mock
    mcp/                  MCP 工具定义、服务端装配、鉴权
    platform/             tbox.ts（百宝箱智能体适配）、知识库导出与检索
    privacy/              mask.ts（PII 脱敏）、consent.ts（分用途授权）
    seed/                 知识图谱与演示人设种子数据
    log.ts                结构化日志（logError / logInfo）
scripts/                  MCP stdio 启动、知识库导出/评估、e2e 验收、测试启动器
mini-programs/            支付宝 / 微信小程序外壳 + shared 共用逻辑
docs/                     本目录
tests/                    node:test 单测，全部走内存库
```

## 3. 关键数据流

```
注册/演示登录
   └─ users + consents（四类用途分别授权）
onboarding
   └─ profiles（JSON 列：education / experience / interests / constraints）
      └─ skill_assessments（维度与技能分，带 evidence 依据）
         └─ profile_snapshots（雷达快照，用于今昔对比）
路径生成（两段式）
   ├─ 图谱定结构：path-recall.ts 用 roles / role_skills / skill_prereqs /
   │               role_transitions 算出可达路线与阶段时长（纯本地，无模型）
   └─ 模型只写文字：career_paths.narrative / rationale
      └─ path_phases → learning_units → tasks
执行与反馈
   ├─ checkins（打卡）→ weekly_reviews（周复盘）
   ├─ tasks 状态流转按 pacing.ts 的难度自适应规则
   └─ scenario_runs / companion_messages + companion_memories
所有对外调用
   └─ audit_logs（动作、提供方、传出数据类型、是否脱敏、耗时）
```

**关键不变量：数值本地算，模型只写文字。** 匹配度、技能缺口、阶段时长、
难度阈值全部由本地图谱计算；模型失败或降级不改变任何数字。

## 4. 单一定义原则

同一个量只允许一处定义，否则两端会漂移：

| 量 | 唯一定义处 |
| --- | --- |
| 阶段时长 | `lib/domain/pacing.ts` 的 `phaseMonths()` |
| 难度自适应阈值 | `lib/domain/pacing.ts` |
| 周起始日 / 本地日期 | `lib/domain/pacing.ts` 的 `toLocalDate()` |
| 技能差距排序 | `lib/domain/profile.ts` 的 `skillGaps()` |
| 敏感属性清单 | `lib/ethics/bias-check.ts` 的 `FLIP_CASES` |
| 授权用途清单 | `lib/privacy/consent.ts` 的 `CONSENT_SCOPES` |
| 导出/删除涉及的表 | `lib/ethics/data-rights.ts` 的 `USER_DATA_TABLES` |

## 5. 持久化

- 位置：默认 `./data/app.db`，可用 `DATABASE_PATH` 覆盖；`:memory:` 表示内存库（测试用）。
- 引擎：`node:sqlite`，`journal_mode=WAL`、`foreign_keys=ON`、`busy_timeout=5000`。
- 迁移策略：DDL 全部 `CREATE TABLE IF NOT EXISTS`，每次启动由 `ensureDb()` 幂等执行；
  `schema_version` 表留作后续演进锚点，当前版本 `1`。
- 表数量：**29 张**（core 15 + graph 10 + evidence 3 + `schema_version` 1）。
- WAL 模式下目录里还会有 `app.db-wal`、`app.db-shm`，备份时三件一起拷。

## 6. 为什么不用 ORM

Prisma / Drizzle 在 SQLite 下都要经过 `better-sqlite3`（需要 node-gyp 本地编译）。
Windows 未装 VS Build Tools 会直接安装失败。改为 `node:sqlite` + 一层薄封装
（`query.ts`：`all/one/run/scalar/tx/parseJson`），代价是手写 SQL，
换来安装环节零失败（要求 Node ≥ 22）。

## 7. 安全模型

| 面 | 机制 | 位置 |
| --- | --- | --- |
| 口令 | scrypt，16 字节随机盐，64 字节派生密钥，`timingSafeEqual` 比较 | `lib/auth/crypto.ts` |
| 会话 | HMAC-SHA256 签名无状态 Cookie `cn_session`，`httpOnly` + `sameSite=lax` + 生产 `secure`，30 天 | `lib/auth/crypto.ts`、`lib/auth/session.ts` |
| 密钥强度 | 生产环境缺 `SESSION_SECRET`、用了模板示例值、或短于 24 位 —— 直接抛错拒绝启动 | `lib/auth/crypto.ts` |
| 授权拦截 | `requireConsent()` 未授权抛 `ConsentRequiredError` → 403，不是提示后照常调用 | `lib/privacy/consent.ts`、`lib/api/handler.ts` |
| PII 脱敏 | 身份证/手机/银行卡/邮箱/链接替换为占位符，返回后还原 | `lib/privacy/mask.ts` |
| MCP 鉴权 | `MCP_SHARED_SECRET` 共享密钥；开发环境未配放行，生产未配直接停止服务 | `lib/mcp/auth.ts` |
| 审计 | 每次模型调用与外部请求落 `audit_logs` | `lib/llm/audited.ts` |
| 注入 | 所有 SQL 参数化绑定，无字符串拼接用户输入 | `lib/db/query.ts` |
| 响应头 | HSTS / nosniff / DENY / Referrer-Policy / Permissions-Policy / CSP | `next.config.ts` |
| 错误暴露 | 生产 500 只回 `服务异常`，真实原因进服务端结构化日志 | `lib/api/handler.ts` |

CSP 保留 `'unsafe-inline'`（Next 内联脚本与样式必需），未开 `'unsafe-eval'`。

## 8. 已知边界

- 单租户 / 本地优先：数据库是单个 SQLite 文件，没有水平扩展设计。
- 无内建限流与验证码：公网部署应在反向代理层加限流。
- CSRF 防护依赖 `sameSite=lax` 与 `Content-Type: application/json`，未引入 token 机制。
- 中文姓名无法靠正则可靠脱敏，只替换档案中登记过的姓名（页面上已明示）。
- 项目路径不能包含中文：Turbopack 会把路径拼进模块 ID 后按字节切片，
  遇多字节字符会 panic；必须放中文路径时在 `dev`/`build` 后加 `--webpack`。
- 知识图谱中的需求指数、薪资、供需缺口、AI 风险均为**模拟数据**，非真实统计。
- 无 Docker 镜像，部署按 `docs/deployment.md` 的 Node 直跑流程。
