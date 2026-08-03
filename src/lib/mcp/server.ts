/**
 * MCP Server 装配
 *
 * 工具定义在 tools.ts，这里只负责把它们注册到 McpServer 实例上。
 * stdio 与 Streamable HTTP 两种传输都调用这个工厂，保证暴露的
 * 工具集完全一致。
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { MCP_TOOLS } from "./tools";

export const SERVER_INFO = {
  name: "career-navigator",
  version: "1.0.0",
} as const;

export function createMcpServer(): McpServer {
  const server = new McpServer(SERVER_INFO);

  for (const tool of MCP_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: {
          title: tool.title,
          readOnlyHint: tool.readOnly,
          // 创建任务是新增而非修改，重复调用会产生多条任务，
          // 如实标注以便客户端决定是否需要用户确认
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async (args) => {
        try {
          const text = await tool.handler(args as Record<string, unknown>);
          return { content: [{ type: "text" as const, text }] };
        } catch (err) {
          return {
            content: [
              {
                type: "text" as const,
                text: `调用失败：${err instanceof Error ? err.message : "未知错误"}`,
              },
            ],
            isError: true,
          };
        }
      }
    );
  }

  return server;
}
