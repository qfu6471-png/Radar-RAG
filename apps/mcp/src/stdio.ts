import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { getConfig } from "@p2/shared";
import { createP2McpServer } from "./tools.js";

async function main(): Promise<void> {
  const config = getConfig();
  const server = createP2McpServer();
  const transport = new StdioServerTransport();

  const shutdown = async (signal: string) => {
    console.error(`[mcp-stdio] shutting down on ${signal}`);
    try {
      await server.close();
    } finally {
      process.exit(0);
    }
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await server.connect(transport);
  console.error(`[mcp-stdio] ready (api=${config.p2ApiBaseUrl}, timeoutMs=${config.p2ApiTimeoutMs})`);
}

main().catch((error) => {
  console.error("[mcp-stdio] fatal", error instanceof Error ? error.message : error);
  process.exit(1);
});
