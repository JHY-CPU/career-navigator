# 参与贡献

## 1. 环境准备

```bash
node -v          # 需 >= 22（用到了内置 node:sqlite）
npm ci
cp .env.example .env.local   # 可选；不配也能完整演示（自动降级到本地兜底模型）
npm run dev
```

`.nvmrc` 已指定 Node 22，用 nvm 的话直接 `nvm use`。

**项目路径不要包含中文**：Turbopack 会把路径拼进模块 ID 后按字节切片，
遇多字节字符会 panic。若无法避免，给命令加 `--webpack`。

## 2. 常用脚本

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 开发服务器 |
| `npm run build` | 生产构建 |
| `npm start` | 跑生产产物（需先 build） |
| `npm run lint` | ESLint |
| `npm test` | 小程序共用逻辑同步检查 + 单元测试（内存库） |
| `npm run test:e2e` | 端到端验收（需先起 dev server） |
| `npm run mini:sync` | 把 `mini-programs/shared/` 同步进两个小程序工程 |
| `npm run mcp` | 启动 MCP stdio 服务器 |
| `npm run kb:export` / `npm run kb:eval` | 知识库导出 / 检索评估 |

细节见 [docs/testing.md](docs/testing.md)。

## 3. 代码约定

- **TypeScript strict**。不使用 `any` 兜底；外部输入（请求体、第三方响应、环境变量）
  必须先校验再使用。
- **请求体校验用 zod**：写接口走 `authedBody(schema, fn)`（`lib/api/handler.ts`），
  不要在业务代码里 `as SomeType` 强转外部数据。
- **数值本地算，模型只写文字。** 匹配度、技能缺口、阶段时长、难度阈值由本地图谱计算，
  模型不参与。这是本项目最重要的不变量——让模型产出数字，它就会编造。
- **同一个量只有一处定义**：阶段时长、难度阈值、周起始日、敏感属性清单、授权用途清单
  都各有唯一出处（见 [docs/architecture.md](docs/architecture.md) §4）。不要在别处再写一份。
- **SQL 一律参数化**：用 `all/one/run/scalar` + 占位符，禁止拼接用户输入。
  表名等必须拼接的字面量只能来自本仓库常量。
- **错误处理**：业务异常抛错，由 `errorResponse()` 统一转成
  `{ ok:false, code, error }`；生产 500 只回「服务异常」，真实原因用
  `logError(scope, err, meta)` 记到服务端日志。
- **注释写「为什么」不写「做什么」**：代码已经说明做了什么，注释要留决策原因与踩过的坑。
- **不新增依赖**：能用 Node 内置（`crypto`、`sqlite`、`node:test`）就不要引包。
  提交 PR 引入新依赖需要说明换来什么、有没有更小的替代。
- **小程序共用逻辑改 `mini-programs/shared/`**，改完跑 `npm run mini:sync`，
  不要直接改两个工程里生成的 `utils/`（文件头已标注自动生成）。

## 4. 提交与 PR

1. 从 `main` 切分支：`git switch -c fix/short-description`。
2. 提交前本地自检三项全绿：

   ```bash
   npm run lint
   npm test
   npm run build
   ```

3. 提交信息用祈使句说清「改了什么、为什么」，一次提交只做一件事。
   例：`fix: 授权撤回后仍被判为已授权（同毫秒时间戳取错行）`。
4. PR 描述里写：问题现象、根因、改法、验证方式（跑了哪些命令、看到什么结果）。
   涉及界面或接口返回的改动用截图 / 请求响应示例说明。
5. **不要修改既有测试的断言来让新代码通过。** 如果认为旧断言是错的，
   在 PR 里单独说明为什么旧行为是错的，并附可复现证据。
6. 不要把 `.env.local`、数据库文件、密钥提交进仓库。

## 5. 安全相关注意

- 会话密钥（`SESSION_SECRET`）与 MCP 共享密钥（`MCP_SHARED_SECRET`）只在 `.env.local`
  或部署环境里配置，不要写进代码或测试夹具。
- 新增会外呼第三方接口的功能，必须：走 `lib/integrations` 的 `sanitizeOutbound` 出口、
  经用户授权（`requireConsent`）、并写审计日志。
- 新增数据表或字段若涉及个人敏感信息，先确认是否真的必要——
  本项目的立场是「不采集就不会被滥用」，见 [docs/privacy-compliance.md](docs/privacy-compliance.md)。
