<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# 项目速览（给 AI 编码助手）

「启航」AI 职业导航系统：Next.js 16 App Router 前后端同仓，数据落本地 SQLite，
大模型只负责文字表达，数值全部本地计算。

## 技术约定

- **TypeScript strict**，不用 `any` 兜底。外部输入（请求体、第三方响应、环境变量）先校验再用。
- **zod 校验请求体**：写接口用 `authedBody(schema, fn)`，不要 `as SomeType` 强转。
- **不新增依赖**：Node 内置能做的就不引包（`crypto`、`node:sqlite`、`node:test`），
  无 ORM、无 bcrypt、无 jose、无 Jest。
- **注释写「为什么」**：解释决策原因与踩过的坑，不复述代码。
- **中台文案用中文**，`code` 之类的机器可读标识用大写英文枚举值。

## 关键不变量（改代码前务必确认没有破坏）

1. **数值本地算，模型只写文字。** 匹配度、技能缺口、阶段时长、难度阈值全部来自
   `lib/domain/*` 的知识图谱计算。模型输出只允许是叙事与建议文本。
2. **同一个量只有一处定义**：`phaseMonths()`（阶段时长）、`pacing.ts`（难度阈值、周起始日）、
   `skillGaps()`（技能差距排序）、`FLIP_CASES`（敏感属性）、`CONSENT_SCOPES`（授权用途）、
   `USER_DATA_TABLES`（导出/删除范围）。不要在别处再写一份。
3. **授权是硬拦截**：`requireConsent()` 未授权直接抛 `ConsentRequiredError` → 403。
   不存在「确认后照常调用」的分支。
4. **不采集敏感属性**：`profiles` 表没有 `gender` / `hukou`，年龄只存 `age_band` 区间。
   `tests/ethics.test.ts` 用 `PRAGMA table_info` 固化这一点。
5. **成功响应结构不变，错误统一信封**：错误一律 `{ ok:false, code, error }`
   （由 `lib/api/handler.ts` 生产）。成功负载各接口自定义，**不要为了统一而改结构**——
   小程序页面按字段直接读取。
6. **生产环境密钥自检**：`SESSION_SECRET` 缺失 / 等于模板示例值 / 短于 24 位 → 启动即抛错；
   生产未配 `MCP_SHARED_SECRET` → MCP 端点拒服。这些都是刻意的，不要"放宽以方便调试"。
7. **小程序共用逻辑的唯一真源是 `mini-programs/shared/`**，改完跑 `npm run mini:sync`。

## 目录职责

| 目录 | 职责 |
| --- | --- |
| `src/app/(app)/` | 登录后页面，共享左侧导航 |
| `src/app/api/**/route.ts` | Route Handler，全部 `runtime = "nodejs"`（`node:sqlite` 不能跑 Edge） |
| `src/components/` | `charts/`（ECharts + 无障碍）、`onboarding/`、`ui/`、`shell/` |
| `src/lib/api/` | Route Handler 统一封装：鉴权、校验、错误转状态码 |
| `src/lib/auth/` | scrypt 口令哈希、HMAC 会话 Cookie |
| `src/lib/db/` | 连接、幂等建表、薄查询层（`all/one/run/tx`）、`latest.ts` 取最新行 |
| `src/lib/domain/` | 业务规则：画像、趋势、路径、任务节奏、场景、陪伴、复盘、证据 |
| `src/lib/ethics/` | 偏见自检、数据导出与彻底删除 |
| `src/lib/llm/` | 提供方注册、OpenAI 兼容实现、结构化输出、审计封装、Mock 兜底 |
| `src/lib/privacy/` | PII 脱敏、分用途授权 |
| `src/lib/integrations/` | 第三方课程 / 岗位对接（远程与本地样本同构） |
| `src/lib/mcp/` | MCP 工具定义、服务端装配、共享密钥鉴权 |
| `src/lib/platform/` | 百宝箱智能体适配、知识库导出与检索 |
| `src/lib/seed/` | 知识图谱与演示人设种子 |
| `scripts/` | MCP stdio、知识库导出/评估、e2e 验收、测试启动器 |
| `tests/` | `node:test` 单测，全部走内存库 |
| `docs/` | 架构、API、部署、隐私合规、测试说明 |
| `mini-programs/` | 支付宝 / 微信小程序工程 + `shared/` 共用逻辑源 |

## 常用脚本

```bash
npm run dev            # 开发服务器
npm run lint           # ESLint
npm test               # 小程序同步检查 + 单元测试（DATABASE_PATH=:memory:）
npm run build          # 生产构建
npm run test:e2e       # 端到端验收（需先起 dev server，BASE 可覆盖地址）
npm run mini:sync      # 同步 mini-programs/shared 到两个小程序工程
```

提交前三项全绿：`npm run lint` → `npm test` → `npm run build`。

## 改代码时的注意事项

- **先读文件再改**：注意现有导出名与调用方，避免破坏接口。
- **最小变更**：不重构无关业务逻辑，不改数据表结构（改动需要同步 `docs/architecture.md` 与迁移说明）。
- **不要修改既有测试的断言来让新代码通过**。若认定旧断言有误，先说明旧行为为何是错的。
- **测试里不要先改 `process.env` 再动态 import**：`tsx` 编译成 CJS，顶层 await 不可用，
  静态 import 会被提升。环境变量由 `scripts/run-tests.mjs` 统一设置。
- **新增外呼第三方接口**：必须经 `requireConsent` 授权、走 `sanitizeOutbound`、写 `audit_logs`。
- **不要提交** `.env.local`、`data/*.db`、任何密钥。

更多细节：`docs/architecture.md`、`docs/api.md`、`docs/deployment.md`、
`docs/privacy-compliance.md`、`docs/testing.md`、`CONTRIBUTING.md`。
