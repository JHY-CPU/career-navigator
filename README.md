# 启航 · AI 职业导航与终身学习伙伴

面向未来工作的 AI 职业导航系统。把「感知 → 认知 → 决策 → 生成 → 执行 → 反馈」
六个环节做成六个可点击的模块，帮用户从「被动就业」转向「主动成长」。

蚂蚁百宝箱企业版赛题 A02 参赛作品。

## 快速开始

需要 Node.js 22 或更高版本（用到了内置的 `node:sqlite`）。

```bash
npm install
npm run dev
```

打开 http://localhost:3000 ，点任意一个演示人设卡片即可进入，
不需要注册、不需要填表、不需要配置 API Key。

### 接入真实大模型（可选）

不配置也能完整演示——系统会自动降级到本地兜底模型，并在界面上明确标注。
想接真实模型：

```bash
cp .env.example .env.local
```

然后编辑 `.env.local`，填入 `DEEPSEEK_API_KEY`。重启开发服务器后生效。

支持 DeepSeek、通义千问、百灵等任何 OpenAI 兼容接口，切换只改环境变量。

## 自检端点

| 地址 | 作用 |
| --- | --- |
| `/api/health` | 数据库建表、外键约束、事务、中文编码 |
| `/api/health/llm` | 脱敏往返、JSON 容错解析、结构化校验、降级兜底、审计留痕 |

演示排练完想恢复初始状态：

```bash
curl -X POST http://localhost:3000/api/demo/reset
```

只清演示账号，真实注册的账号不受影响。

## 技术栈

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 框架 | Next.js 16 | 前后端同仓，一个命令启动 |
| 语言 | TypeScript | 严格模式 |
| 样式 | Tailwind CSS v4 | 深色主题，自写少量组件 |
| 图表 | ECharts 6 | 雷达图、趋势图 |
| 数据库 | `node:sqlite`（Node 内置） | 零原生编译依赖，见下方说明 |
| 大模型 | DeepSeek / 通义千问 / 百灵 | OpenAI 兼容协议 + Mock 兜底 |
| 认证 | Node 内置 `crypto` | scrypt 哈希 + HMAC 签名 Cookie |

### 为什么不用 ORM

Prisma 与 Drizzle 在 SQLite 下都要经过 `better-sqlite3`——一个需要 node-gyp
本地编译的原生模块。Windows 上没装 Visual Studio Build Tools 会直接安装失败。
改用 Node 22 内置的 `node:sqlite` 加一层薄的类型化查询封装，
代价是手写 SQL，换来的是安装环节零失败可能。

### 已知环境限制

**项目路径不能包含中文。** Turbopack 会把项目路径拼进模块 ID 后按字节切片，
遇到多字节字符会 panic（`ident.rs`: `not a char boundary`）。
若必须放在中文路径下，需在 `dev`/`build` 命令后加 `--webpack` 绕开。

## 目录结构

```
src/
  app/
    (app)/          登录后页面（共享左侧导航）
    api/            后端接口
  components/
    charts/         ECharts 封装
    shell/          导航与布局
    ui/             基础组件
  lib/
    auth/           口令哈希与会话
    db/             建表、迁移、类型化查询
    domain/         能力维度、画像计算
    llm/            大模型适配、结构化输出、审计封装
    privacy/        PII 脱敏管道
    seed/           知识图谱与演示人设种子数据
```

## 数据来源声明

知识图谱中的岗位需求指数、薪资区间、技能供需缺口、AI 替代风险等数值，
均为参赛团队参考公开行业报告与招聘平台岗位描述**自行构造的模拟数据**，
用于演示分析逻辑，不代表真实市场统计结论。界面相应位置均有明示。

三个演示人设为虚构人物，不含任何真实个人信息。

## 隐私与伦理

- 所有发往第三方模型的文本先过 PII 脱敏管道，姓名、手机号、身份证、
  邮箱等替换为可逆占位符，返回后还原
- 全部模型调用经过统一审计封装，记录提供方、模型、数据类型、是否脱敏
- 岗位匹配度计算刻意不使用学历、年龄、性别、院校层次等因素
- 数据存在本机 SQLite 文件中，支持一键导出与彻底删除

## 开源代码使用说明

本项目使用的第三方开源组件均通过 npm 引入，许可证与版本见 `package.json`
与 `package-lock.json`。主要依赖：Next.js（MIT）、React（MIT）、
Tailwind CSS（MIT）、ECharts（Apache-2.0）、Zod（MIT）。
未直接复制任何第三方项目的源码。
