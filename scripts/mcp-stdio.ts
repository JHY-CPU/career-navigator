/**
 * MCP stdio 服务器入口
 *
 * 用途：给本机 MCP 客户端（Claude Desktop、Cursor 等）接入。
 * 运行：npm run mcp
 *
 * 注意 stdout 被 JSON-RPC 协议独占，任何调试输出必须走 stderr，
 * 否则会污染协议流导致客户端解析失败。
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer, SERVER_INFO } from "../src/lib/mcp/server";
import { ensureDb } from "../src/lib/db/migrate";
import { MCP_TOOLS } from "../src/lib/mcp/tools";

async function main() {
  ensureDb();

  const server = createMcpServer();
  const transport = new StdioServerTransport();

  // 只能用 stderr：stdout 属于协议
  process.stderr.write(
    `[mcp] ${SERVER_INFO.name} v${SERVER_INFO.version} 已启动，` +
      `暴露 ${MCP_TOOLS.length} 个工具：${MCP_TOOLS.map((t) => t.name).join(", ")}\n`
  );
  // stdio 传输不需要共享密钥：进程由本机客户端直接拉起，
  // 谁能启动这个进程就已经能读本机的数据库文件了，再加一层密钥
  // 挡不住任何人。密钥是给 HTTP 端点用的——那才是暴露在网络上的入口。
  process.stderr.write(
    `[mcp] 传输方式 stdio（本机进程，不校验共享密钥）。` +
      `HTTP 端点 /api/mcp 的鉴权由 MCP_SHARED_SECRET 控制。\n`
  );

  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(`[mcp] 启动失败：${err?.message ?? err}\n`);
  process.exit(1);
});
