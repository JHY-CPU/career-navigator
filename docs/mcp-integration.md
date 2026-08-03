# MCP 协议对接方案与实现说明

## 为什么用 MCP

赛题要求「平台适配度」，而适配有两种做法：把系统功能在平台上重做一遍，
或者让平台的智能体能调用本系统。前者是重复劳动且必然产生功能漂移，
后者才是真正的集成。

MCP（Model Context Protocol）解决的正是这件事：它让智能体能以标准方式
调用外部系统的工具。本系统实现了 MCP Server，暴露 6 个职业域工具。
架构上是**平台智能体当大脑，本系统当身体**：

```
用户 ──→ 百宝箱平台智能体（对话、编排、知识库检索）
              │
              │ MCP 协议调用
              ↓
        本系统 MCP Server
              │
              ├─ 读：岗位趋势、技能缺口、能力雷达、路径进度
              └─ 写：创建任务
```

## 两种接入方式

同一套工具定义（`src/lib/mcp/tools.ts`），两种传输层，保证暴露的能力完全一致。
分开写在两个文件里是刻意的：工具定义只有一处，不会出现 stdio 能调、HTTP 调不了的情况。

### 方式一：Streamable HTTP（推荐用于平台对接）

端点：`POST /api/mcp`

无状态模式，每个请求独立处理。代价是不支持服务端主动推送，
换来的是可水平扩容、无需管理会话过期。

自描述：浏览器直接打开 `GET /api/mcp` 可看到工具清单与 JSON Schema。

#### 鉴权

这个端点能读用户画像、能写任务，公网暴露必须鉴权。用共享密钥而非 OAuth：
调用方是服务端（平台智能体、本机 MCP 客户端），不是浏览器里的终端用户，
没有授权码回跳的场景。

配置环境变量（至少 16 位）：

```bash
# 生成一个
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

```
MCP_SHARED_SECRET=生成出来的值
```

调用时二选一：

```
Authorization: Bearer <MCP_SHARED_SECRET>
X-MCP-Secret: <MCP_SHARED_SECRET>
```

支持两种是因为有些平台只允许配自定义 header，不能改 Authorization。

行为说明：

| 情况 | 结果 |
| --- | --- |
| 未配置密钥 + 开发环境 | 放行，本机演示不用配 |
| 未配置密钥 + 生产环境 | 返回 500 并拒绝服务，防止忘配就上线 |
| 密钥不足 16 位 | 返回 500，太短的密钥等于没有 |
| 无凭证 / 凭证错误 | 401，带 `WWW-Authenticate` 头，JSON-RPC 错误码 `-32001` |
| `GET /api/mcp` | 不鉴权。只返回工具结构不含用户数据，保持开放便于配错时自查 |

密钥比较用 SHA-256 后 `timingSafeEqual`，避免逐位比较的时序侧信道，
同时哈希后长度恒定，不泄露真实密钥长度。

`GET /api/mcp` 会返回密钥指纹（SHA-256 前 8 位），用来核对两端是否配了
同一个密钥，不回显密钥本身。

stdio 方式不校验密钥：进程由本机客户端直接拉起，能启动这个进程的人
已经能读本机数据库文件了，再加一层密钥挡不住任何人。

握手示例：

```bash
curl -X POST http://localhost:3000/api/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer $MCP_SHARED_SECRET" \
  -d '{
    "jsonrpc": "2.0", "id": 1, "method": "initialize",
    "params": {
      "protocolVersion": "2025-06-18",
      "capabilities": {},
      "clientInfo": { "name": "tbox-agent", "version": "1.0" }
    }
  }'
```

返回：

```json
{
  "result": {
    "protocolVersion": "2025-06-18",
    "capabilities": { "tools": { "listChanged": true } },
    "serverInfo": { "name": "career-navigator", "version": "1.0.0" }
  },
  "jsonrpc": "2.0", "id": 1
}
```

调用工具：

```bash
curl -X POST http://localhost:3000/api/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer $MCP_SHARED_SECRET" \
  -d '{
    "jsonrpc": "2.0", "id": 2, "method": "tools/call",
    "params": {
      "name": "get_skill_gaps",
      "arguments": { "user": "demo_newgrad", "limit": 4 }
    }
  }'
```

### 方式二：stdio（用于本机 MCP 客户端）

```bash
npm run mcp
```

在 Claude Desktop 或 Cursor 的配置文件里加：

```json
{
  "mcpServers": {
    "career-navigator": {
      "command": "npm",
      "args": ["run", "mcp"],
      "cwd": "C:/Users/21308/OneDrive/Desktop/ant-contest/career-navigator"
    }
  }
}
```

注意 stdout 被 JSON-RPC 协议独占，所有日志走 stderr。这是 stdio 传输的硬要求，
往 stdout 打一行调试信息就会让客户端解析失败。

## 工具清单

| 工具 | 类型 | 用途 |
| --- | --- | --- |
| `get_role_trends` | 只读 | 岗位需求趋势、薪资、AI 替代风险、不可替代性 |
| `get_skill_gaps` | 只读 | 用户能力雷达、岗位匹配度、优先补齐的技能缺口 |
| `recommend_courses` | 只读 | 按技能关键词推荐课程/文档/实战项目 |
| `get_learning_path` | 只读 | 当前激活路径的阶段划分、学习单元、里程碑 |
| `get_progress` | 只读 | 任务完成情况、打卡连续天数、技能半衰期预警 |
| `create_task` | 写 | 在用户任务看板创建任务 |

### 用户标识

涉及个人数据的工具接受 `user` 参数，可传 userId 或 email，系统会解析。
支持两种是为了方便平台侧对接——平台可能只拿到用户邮箱。

用户不存在时返回 `isError: true` 与明确提示，而不是静默返回空数据。

### 只开放一个写工具

`create_task` 是唯一的写操作。没有开放「修改画像」「生成路径」这类工具，
原因是这些操作有复杂的前置校验与联动（比如生成路径要检查授权、要走两段式流程、
要处理版本历史）。通过 MCP 绕过这些校验会破坏数据一致性。

## 安全边界

1. **不暴露原始 PII**：所有工具都不返回邮箱、简历原文、对话记录。
   `get_skill_gaps` 返回能力分数与技能名，不返回身份信息。
2. **按 userId 隔离**：不存在「列出所有用户」这类工具，调用方必须知道具体的用户标识。
3. **写操作有参数校验**：`create_task` 的 `dueDate` 必须是 `YYYY-MM-DD` 格式，
   `estHours` 限制在 0.5-40 之间，标题长度受限。
4. **annotations 如实标注**：`create_task` 标记为 `readOnlyHint: false` 且
   `idempotentHint: false`——重复调用会产生多条任务，客户端应据此决定是否需要用户确认。

## 百宝箱平台侧配置

拿到企业版账号后：

1. 登录 https://b.tbox.cn，进入企业版工作空间
2. 新建智能体，模型选百灵或通义千问
3. 挂载知识库（先运行 `npm run kb:export` 导出，见 `kb-export/README.md`）
4. 在「工具」或「插件」配置里添加 MCP Server：
   - 地址填 `https://你的域名/api/mcp`
   - 请求头加 `Authorization: Bearer <你设置的 MCP_SHARED_SECRET>`
   - 若平台不支持自定义 Authorization，改用 `X-MCP-Secret` 头
   - 配好后打开 `https://你的域名/api/mcp` 核对返回的密钥指纹是否与本地一致
5. 在系统提示词里说明工具用途，例如：

```
你是 AI 职业导航助手。你可以通过工具读取用户的实时能力画像与学习进度：
- 用户问「我现在什么水平」「还差什么」时，调用 get_skill_gaps
- 用户问「我的计划是什么」时，调用 get_learning_path
- 用户问某个岗位前景时，调用 get_role_trends
- 与用户商定了具体行动项后，用 create_task 写进他的任务看板

注意：工具返回的岗位需求、薪资等数值为模拟数据，转述时要说明这一点。
不要替用户做职业选择决定，先反问帮他想清楚决策条件。
```

6. 配置本系统的环境变量，让对话也能反向经过平台：

```
TBOX_AGENT_ENDPOINT=平台提供的智能体调用地址
TBOX_AGENT_KEY=平台密钥
TBOX_AGENT_ID=智能体 ID
TBOX_AGENT_NAME=智能体展示名

# MCP 端点鉴权，部署到公网前必须配
MCP_SHARED_SECRET=至少 16 位的随机值
```

配置后 `POST /api/agent/proxy` 会转发给平台智能体；未配置则直连大模型，
功能一致只是少了平台编排。平台不可用时自动降级为直连，演示不会中断。

## 已验证的调用

以下是在本机实际跑通的结果（`npm run dev` 后执行）：

```
initialize        → protocolVersion 2025-06-18，serverInfo career-navigator v1.0.0
tools/list        → 6 个工具全部列出
get_role_trends   → 返回 AI 应用工程师 +38%、AI 产品经理 +32%、全栈工程师 +16%
get_skill_gaps    → 返回匹配度 39%，缺口 RAG 12/75、Agent 编排 10/72
get_progress      → 返回 3 个待办任务及各自验收标准、技能半衰期预警
create_task       → 创建成功，中文标题与验收标准正确存储（UTF-8 无乱码）
不存在的用户       → isError: true，提示「未找到用户」

配置 MCP_SHARED_SECRET 后：
GET /api/mcp      → 200，required: true，返回密钥指纹（不回显密钥）
无凭证 POST        → 401 + WWW-Authenticate 头，JSON-RPC 错误码 -32001
错误凭证           → 401
等长但内容不同的凭证 → 401（时序恒定比较）
Bearer 正确凭证    → 200，6 个工具正常返回
X-MCP-Secret 凭证 → 200
```
