# API 说明

所有接口都在 `src/app/api/**/route.ts`，运行在 Node 运行时（`node:sqlite` 不能跑 Edge）。

## 1. 约定

### 鉴权

| 方式 | 适用 | 说明 |
| --- | --- | --- |
| 会话 Cookie `cn_session` | 除 MCP 与健康检查外的全部接口 | `httpOnly`，HMAC 签名，30 天 |
| `MCP_SHARED_SECRET` | `/api/mcp` | 请求头带共享密钥；开发环境未配置时自动放行，生产未配置直接返回 500 拒服 |
| 无 | `/api/health`、`/api/health/llm`、`/api/health/companion`、`/api/mini/*` | 健康检查与小程序摘要（后者未登录时返回 `ok:false` + `needLogin`，不是 401） |

### 统一错误信封

```json
{ "ok": false, "code": "UNAUTHORIZED", "error": "未登录" }
```

| code | HTTP | 含义 |
| --- | --- | --- |
| `UNAUTHORIZED` | 401 | 未登录或会话过期 |
| `CONSENT_REQUIRED` | 403 | 缺少某个用途的授权，附带 `scope` |
| `INVALID_INPUT` | 400 | zod 校验失败，附带 `issues[]` |
| `INTERNAL` | 500 | 服务异常（生产不回内部细节，原因见服务端日志） |

> **成功响应不带 `ok: false` 信封**：各接口返回自己的业务结构（部分接口额外带
> `ok: true`，如 `/api/mini/*`）。这是刻意保留的兼容行为，改动会打断小程序页面。
> 错误信封经 `lib/api/handler.ts` 统一生产。

### 请求体校验

写接口统一用 `authedBody(schema, fn)`：先鉴权，再用 zod 解析 `request.json()`，
失败自动转 400。禁止在业务代码里手写 `as SomeType` 强转外部输入。

## 2. 端点清单（按域）

### 认证与账号

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/register` | 邮箱 + 口令注册，成功后写会话 Cookie |
| POST | `/api/auth/login` | 登录 |
| GET | `/api/auth/demo?key=student\|fresh_grad\|transition` | 演示人设一键登录 |
| GET | `/api/auth/me` | 当前用户（含人格设置、授权状态） |
| DELETE | `/api/auth/me` | 注销并清除 Cookie |
| POST | `/api/demo/reset` | 重置演示账号数据（不动真实注册账号） |

### 画像与授权

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/profile` | 读取画像 / 分步写入画像补丁 |
| GET | `/api/profile/summary` | 首页与画像页的聚合摘要（维度、基线快照、活动统计） |
| POST | `/api/profile/parse-resume` | 简历原文解析（脱敏后交模型，返回结构化候选字段） |
| GET / POST | `/api/consent` | 读取各用途授权状态 / 记录一次授权或撤回 |

### 趋势与路径

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/trends` | 岗位需求趋势、技能供需缺口、AI 风险散点数据 |
| GET / POST | `/api/path` | 读取当前路径 / 生成新路径（图谱定结构 + 模型写文字） |
| POST | `/api/path/activate` | 切换版本为当前生效 |
| POST | `/api/path/replan` | 局部重规划（保留已完成阶段） |

### 执行

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/tasks` | 任务列表 / 新建与状态流转 |
| POST | `/api/checkin` | 打卡（时长、情绪、备注） |
| GET | `/api/resources` | 课程与岗位资源匹配（需 `third_party` 授权，否则用本地样本） |
| GET / POST | `/api/evidence` | 能力证据链读写 |
| GET | `/api/evidence/report` | 能力证据报告 |

### 反馈与陪伴

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/review` | 周复盘统计与生成 |
| GET / POST | `/api/scenarios` | 场景列表 / 场景对话与评分 |
| POST | `/api/companion` | AI 伙伴对话（需 `llm_processing` 授权） |
| POST | `/api/companion/memory` | 长期记忆的增改删 |
| GET / POST | `/api/ethics` | 偏见自检、审计日志、数据导出与删除 |

### 多端

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/mini/summary` | 小程序首页摘要，字段扁平、只读 |
| GET / POST | `/api/mini/tasks` | 小程序任务只读列表与打卡 |

### 平台对接与自检

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/mcp` | MCP Streamable HTTP：工具清单自描述 / 调用（共享密钥鉴权） |
| GET / POST | `/api/agent/proxy` | 百宝箱智能体转发（未配置时降级直连模型） |
| GET | `/api/health` | 建表、外键、事务、中文编码冒烟 |
| GET | `/api/health/llm` | 脱敏往返、JSON 容错解析、结构化校验、降级、审计留痕 |
| GET | `/api/health/companion` | 情绪与决策分类器自检 |

## 3. 示例

### 读取画像摘要

```http
GET /api/profile/summary
Cookie: cn_session=<signed-token>
```

```json
{
  "user": { "displayName": "林小雨", "isDemo": true },
  "dimensions": [{ "key": "knowledge", "label": "知识密度" }],
  "overall": 52.4,
  "radar": { "knowledge": 58, "practice": 41 },
  "assessed": [{ "key": "knowledge", "score": 58, "evidence": "课程项目" }],
  "topGaps": [{ "skillId": "sk_rag", "skillName": "RAG 检索增强", "current": 20, "bar": 70, "gap": 50 }],
  "baseline": { "label": "初次评估", "radar": { "knowledge": 40 }, "createdAt": "2025-07-01T02:10:11.000Z" },
  "activity": { "checkins": 12, "tasks": { "done": 8, "todo": 3 } }
}
```

未登录：

```json
{ "ok": false, "code": "UNAUTHORIZED", "error": "未登录" }
```

### 缺少授权时调用模型

```http
POST /api/companion
Content-Type: application/json
Cookie: cn_session=<signed-token>

{ "message": "我该不该换工作？" }
```

```json
{
  "ok": false,
  "code": "CONSENT_REQUIRED",
  "error": "此功能需要「交由大模型处理（脱敏后）」授权。不授权仍可使用图谱分析、雷达图与任务管理，但无法生成个性化路径与对话",
  "scope": "llm_processing"
}
```

### 小程序摘要（未登录）

```json
{
  "ok": false,
  "code": "UNAUTHORIZED",
  "error": "还没有登录。请先在 Web 端登录，或点下方任一入口进入后登录",
  "needLogin": true
}
```

小程序页面靠 `ok` 与 `needLogin` 判断，`code` 是新增字段，不影响既有取值路径。

## 4. MCP 工具

MCP 暴露 6 个职业域工具，stdio（`npm run mcp`）与 HTTP（`/api/mcp`）共用同一套定义。
工具清单、JSON Schema 与调用示例见 [mcp-integration.md](./mcp-integration.md)。
