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
import { verifyMcpRequest, mcpAuthStatus } from "@/lib/mcp/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  ensureDb();

  // 鉴权放在最前面：这个端点能读画像、能写任务，
  // 校验之前不应该做任何数据库操作之外的事
  const auth = verifyMcpRequest(request);
  if (!auth.ok) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          // -32001 用于鉴权类错误，与内部错误 -32603 区分开，
          // 客户端能据此判断是该补凭证还是该重试
          code: -32001,
          message: auth.message,
        },
        id: null,
      },
      {
        status: auth.status,
        headers:
          auth.status === 401
            ? { "WWW-Authenticate": 'Bearer realm="career-navigator-mcp"' }
            : {},
      }
    );
  }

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

/**
 * 自描述：浏览器直接打开就能看到工具清单
 *
 * 刻意不对 GET 鉴权。它只返回工具名称与参数结构（这些在 docs 里也是公开的），
 * 不含任何用户数据。保持开放的好处是配错密钥时还能打开这个页面自查——
 * 连自描述都要凭证的话，排查会变成盲猜。
 */
export async function GET() {
  ensureDb();
  const auth = mcpAuthStatus();

  return NextResponse.json({
    ok: true,
    server: SERVER_INFO,
    transport: "streamable-http (stateless)",
    endpoint: "/api/mcp",
    protocol: "MCP",
    auth,
    note:
      "POST 到本端点进行 JSON-RPC 通信" +
      (auth.required ? "，需带 Authorization: Bearer <MCP_SHARED_SECRET>" : "") +
      "。也可用 stdio 方式接入：npm run mcp（见 docs/mcp-integration.md）。",
    tools: toolManifest(),
  });
}
