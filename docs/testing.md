# 测试说明

## 1. 单元测试：`npm test`

`package.json` 里这条命令做两件事：

```bash
node mini-programs/sync-shared.js --check && node scripts/run-tests.mjs
```

1. **小程序共用逻辑同步检查**：`mini-programs/shared/` 是唯一真源，
   两个小程序工程的 `utils/` 是复制出来的产物（小程序编译器不允许引用工程根目录之外的文件）。
   `--check` 模式只比对内容，不一致就非零退出。修完源文件后跑：

   ```bash
   npm run mini:sync
   ```

2. **跑单测**：`scripts/run-tests.mjs` 用 `npx tsx --test tests/*.test.ts tests/*.test.tsx`
   起 Node 内置测试运行器，并**为子进程设置 `DATABASE_PATH=:memory:`**。

### 数据隔离

- 测试全部走内存 SQLite，不碰开发库 `data/app.db`。
- 为什么不在 `package.json` 里直接写 `DATABASE_PATH=:memory: tsx ...`：那是 POSIX 语法，
  Windows `cmd` 不认；为一个环境变量装 `cross-env` 又多一个依赖，用 Node 起子进程更省事。
- 测试文件里**不要**试图先 `process.env.DATABASE_PATH = ":memory:"` 再动态 import：
  `tsx` 编译成 CJS，顶层 await 不可用，而静态 import 会被提升到赋值之前。
  正确做法是依赖启动器已设好环境变量，必要时用断言自证（见 `tests/regression.test.ts`）。

### 现有测试分布

| 文件 | 覆盖 |
| --- | --- |
| `auth.test.ts` | scrypt 哈希（非明文、随机盐、错误口令拒绝）、HMAC 会话（验签、篡改、过期） |
| `consent.test.ts` | 授权硬拦截、scope 互不影响、撤回生效、授权历史追加留痕 |
| `ethics.test.ts` | 敏感字段不落库（PRAGMA 验证）、翻转用例结构、自检结果与回滚 |
| `privacy.test.ts` | PII 脱敏往返、已知局限、占位符长度 |
| `domain.test.ts` | 画像、匹配度、技能差距、阶段时长、任务节奏 |
| `path-math.test.ts` | 路径计算与阶段划分口径 |
| `evidence.test.ts` | 能力证据链 |
| `companion.test.ts` | 情绪/决策分类器与对话规则 |
| `mock-scenario.test.ts` | 场景兜底逻辑 |
| `mcp-auth.test.ts` | MCP 共享密钥鉴权各分支、平台响应解析 |
| `mini-shared.test.ts` | 小程序共用逻辑与同步产物一致 |
| `kb-retrieval.test.ts` | 知识库 BM25 检索 |
| `chart-a11y.test.ts` / `chart-a11y-markup.test.tsx` | 图表无障碍（aria-label、数据表、阈值一致） |
| `regression.test.ts` | 审计中实测复现过的真实缺陷 |

用例**总数以 `npm test` 的实际输出为准**，不在文档里写死，避免文档与代码漂移。

## 2. 端到端验收：`npm run test:e2e`

```bash
npm run dev        # 另开一个终端
npm run test:e2e
```

- 脚本：`scripts/e2e-check.ts`，用**全新注册的用户**走完「注册 → 画像 → 路径 → 任务 →
  打卡 → 复盘 → 证据 → 导出」的完整链路，逐步断言。
- 目标地址默认 `http://localhost:3000`，可用 `BASE` 覆盖：
  `BASE=http://localhost:3001 npm run test:e2e`。
- 该脚本会真实写库。建议指向开发库或临时库（`DATABASE_PATH=./data/e2e.db npm run dev`），
  不要对着生产实例跑。
- 断言条数以脚本输出末尾的 `passed / failed` 为准。

## 3. CI

`.github/workflows/ci.yml`：Node 22 → `npm ci` → `npm run lint` → `npm test` →
`npm run build` → 起 `next start` 用 `curl` 轮询 `/api/health` 就绪后跑 `npm run test:e2e`。

e2e 这一步设为 `continue-on-error: true`：它依赖端口与启动时序，偶发不稳定不应阻断合并，
但失败会以黄色警告形式标出，需要人工看日志。

## 4. 怎么看失败

1. **先看是哪一步**：`npm test` 失败可能来自同步检查（`sync-shared --check`），
   提示里会指明哪个生成文件与源文件不一致 —— 跑 `npm run mini:sync` 即可。
2. **单测失败**：`node:test` 输出里有 `not ok N - 用例名` 与 `error:` 段，
   包含断言信息与实际值。`describe` 嵌套时会给出完整路径。
3. **只跑一个文件**（最快）：

   ```bash
   DATABASE_PATH=":memory:" npx tsx --test tests/auth.test.ts
   ```

4. **只跑一个用例**：Node 22 支持 `--test-name-pattern`：

   ```bash
   DATABASE_PATH=":memory:" npx tsx --test --test-name-pattern="过期" tests/auth.test.ts
   ```

5. **e2e 失败**：脚本输出 `FAIL` 行说明断在哪一步；同时看 dev server 终端日志。
   常见原因：服务没起来、用的不是同一个库、前一次 e2e 残留数据（换 `DATABASE_PATH` 可排除）。
6. **build 失败但 lint 通过**：多为类型收窄或 Next 16 的 API 变更（如 `cookies()` 已异步），
   看 `npm run build` 输出的第一个错误，后续错误常是它的连锁反应。

## 5. 提交前自检

```bash
npm run lint
npm test
npm run build
```

三项全绿再提交。有新逻辑就补测试，且**不要修改既有测试的断言来让新代码通过**——
断言变了要先说明为什么旧行为是错的。
