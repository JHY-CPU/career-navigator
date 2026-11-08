# 部署说明

## 1. 前置要求

- **Node.js ≥ 22**：项目用 `node:sqlite`，Node 20 及以下没有稳定实现。
  `package.json` 已声明 `"engines": { "node": ">=22" }`，`.nvmrc` 为 `22`。
- npm（随 Node 提供）。
- 可读写的本地目录（SQLite 数据文件所在处）。
- **项目路径不能包含中文**：Turbopack 会把路径拼进模块 ID 后按字节切片，
  遇多字节字符会 panic。必须放中文路径时给命令加 `--webpack`（如
  `next dev --webpack` / `next build --webpack`）。
- 当前仓库**没有 Dockerfile**，按下面的直跑流程部署；需要容器化可后续补。

## 2. 环境变量

`cp .env.example .env.local` 后按需填写。全部可缺省——不配任何变量也能完整演示
（自动降级到本地兜底模型），只是没有真实模型输出。

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `SESSION_SECRET` | **生产必填** | 会话签名密钥。生产环境缺失、等于模板示例值、或长度 < 24 都会拒绝启动。生成：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `DATABASE_PATH` | 否 | SQLite 文件路径，默认 `./data/app.db`；`:memory:` 为内存库（测试用） |
| `MCP_SHARED_SECRET` | **公网必填** | `/api/mcp` 共享密钥，至少 16 位。开发环境未配自动放行；**生产环境未配直接停止服务** |
| `LLM_PROVIDER` | 否 | `deepseek`（默认）/ `qwen` / `bailing` / `mock` |
| `DEEPSEEK_API_KEY` | 否 | DeepSeek Key；缺失则降级到 Mock |
| `DEEPSEEK_BASE_URL` | 否 | 默认 `https://api.deepseek.com` |
| `DEEPSEEK_MODEL` | 否 | 默认 `deepseek-chat` |
| `DASHSCOPE_API_KEY` | 否 | 通义千问 / DashScope 兼容模式 Key |
| `QWEN_MODEL` | 否 | 默认 `qwen-plus` |
| `BAILING_API_KEY` | 否 | 百灵大模型 Key |
| `BAILING_BASE_URL` | 否 | 百灵接入地址 |
| `TBOX_AGENT_ENDPOINT` | 否 | 百宝箱智能体调用地址（旧名 `TBOX_ENDPOINT` 仍兼容） |
| `TBOX_AGENT_KEY` | 否 | 百宝箱密钥（旧名 `TBOX_API_KEY` 仍兼容） |
| `TBOX_AGENT_ID` | 否 | 智能体 ID；与上面两项凑齐才启用转发 |
| `TBOX_AGENT_NAME` | 否 | 智能体展示名，仅用于审计日志 |
| `COURSE_API_URL` / `COURSE_API_KEY` / `COURSE_API_NAME` | 否 | 第三方课程接口，不配则用本地样本数据 |
| `JOB_API_URL` / `JOB_API_KEY` / `JOB_API_NAME` | 否 | 第三方岗位接口，同上 |
| `EMBEDDING_API_KEY` / `EMBEDDING_ENDPOINT` / `EMBEDDING_MODEL` / `EMBEDDING_BATCH` | 否 | 仅 `npm run kb:eval` 的向量检索评估用 |

**不要把 `.env.local` 提交进仓库。** 它已在 `.gitignore` 中。

## 3. 构建与启动

```bash
npm ci
npm run build
npm start          # 默认 3000 端口，可用 -p 指定
```

开发模式：`npm run dev`。

`npm start` 要求先 `npm run build`，否则会报找不到 `.next` 产物。

## 4. 数据目录与备份

- 默认文件：`./data/app.db`（可用 `DATABASE_PATH` 改）。
- 运行时开启 WAL，同目录会有 `app.db-wal`、`app.db-shm`。
- **备份必须三件一起拷**，或先停服再拷 `app.db`；只拷主文件可能丢最近的写入。
- 简单备份：

```bash
sqlite3 data/app.db ".backup 'data/backup-$(date +%Y%m%d).db'"
```

- 建表是幂等的（`CREATE TABLE IF NOT EXISTS`），首次启动自动建好 29 张表，
  无需手工初始化。演示排练完想恢复初始状态：`curl -X POST http://localhost:3000/api/demo/reset`
  （只清演示账号，真实注册账号不受影响）。

## 5. 健康检查

| 地址 | 用途 |
| --- | --- |
| `/api/health` | 建表、外键约束、事务回滚、中文编码冒烟。返回非 200 即视为异常 |
| `/api/health/llm` | 脱敏往返、JSON 容错解析、结构化校验、降级兜底、审计留痕 |
| `/api/health/companion` | 情绪与决策分类器自检 |

反向代理 / 编排系统的存活探测建议指向 `/api/health`：

```bash
until curl -fsS http://localhost:3000/api/health > /dev/null; do sleep 2; done
```

## 6. 反向代理与 TLS

- 应用已通过 `next.config.ts` 对全部路径下发安全响应头：HSTS（2 年，含子域，preload）、
  `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy`、
  `Permissions-Policy`、CSP。
- **HSTS 要求站点全程 HTTPS**：先配好 TLS 再上线，否则浏览器会记住 https 而访问失败。
- CSP 为 `default-src 'self'`：页面不加载外部 CDN 资源。若要接入外部字体/图片，
  需同步修改 `next.config.ts` 的 `font-src` / `img-src`，不要改成 `*`。
- `secure` Cookie 依赖 `NODE_ENV=production`（`npm start` 默认是）；反向代理转发时
  保留 `Host` 与 `X-Forwarded-Proto`，否则可能出现登录后立即掉线。
- 建议在代理层加：请求体大小限制、速率限制（应用内未内置限流）、访问日志。

## 7. 常见问题

| 现象 | 原因 / 处理 |
| --- | --- |
| 启动即报「必须设置 SESSION_SECRET」 | 生产环境缺密钥。按 §2 生成并填入 |
| 启动即报「仍是 .env.example 里的示例值」 | 密钥等于模板占位值，视为已泄露，必须换 |
| `/api/mcp` 返回 500 | 生产环境未配 `MCP_SHARED_SECRET`，属刻意的拒服保护 |
| `npm run build` 里 Turbopack panic（`not a char boundary`） | 项目路径含中文，见 §1 |
| 数据库被锁 `SQLITE_BUSY` | 已有 `busy_timeout=5000`；多实例共享同一 SQLite 文件仍不推荐 |
| 模型输出全是兜底内容 | 未配 Key 或 Key 失效，属预期降级；界面会标注 |
