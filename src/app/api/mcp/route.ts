/**
 * MCP Streamable HTTP 端点
 *
 * 用 WebStandardStreamableHTTPServerTransport 而不是 Express 版——
 * Next.js Route Handler 收发的就是 Web 标准 Request/Response，
 * 不需要中间再套一层 Node 流适配。
 *
 * 无状态模式（不生成 sessionId）：每个请求独立处理。
 * 代价是不支持服务端主动推送，但换来的是可以水平扩容、
 * 也不用管会话过期清理——对本系统的用途够了。
 *
 * GET 返回自描述清单，方便在浏览器里直接确认端点是否正常。
 */
import { NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { ensureDb } from "@/lib/db/migrate";
import { createMcpServer, SERVER_INFO } from "@/lib/mcp/server";
import { toolManifest } from "@/lib/mcp/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  ensureDb();

  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    // 无状态模式
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);

  try {
    return await transport.handleRequest(request);
  } catch (err) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "内部错误",
        },
        id: null,
      },
      { status: 500 }
    );
  }
}

/** 自描述：浏览器直接打开就能看到工具清单 */
export async function GET() {
  ensureDb();
  return NextResponse.json({
    ok: true,
    server: SERVER_INFO,
    transport: "streamable-http (stateless)",
    endpoint: "/api/mcp",
    protocol: "MCP",
    note:
      "POST 到本端点进行 JSON-RPC 通信。也可用 stdio 方式接入：" +
      "npm run mcp（见 docs/mcp-integration.md）。",
    tools: toolManifest(),
  });
}
