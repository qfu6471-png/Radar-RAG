import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { getConfig } from "@p2/shared";
import { createP2McpServer } from "./tools.js";

interface SessionRuntime {
  server: ReturnType<typeof createP2McpServer>;
  transport: StreamableHTTPServerTransport;
}

const config = getConfig();
const sessions = new Map<string, SessionRuntime>();

function readRequestBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "DELETE") {
    return Promise.resolve(undefined);
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];

    req.on("data", (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve(undefined);
        return;
      }

      const raw = Buffer.concat(chunks).toString("utf-8").trim();
      if (!raw) {
        resolve(undefined);
        return;
      }

      try {
        resolve(JSON.parse(raw) as unknown);
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function writeJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { "content-type": "application/json" });
  res.end(JSON.stringify(payload));
}

function getSessionId(req: IncomingMessage): string | undefined {
  const value = req.headers["mcp-session-id"];
  if (Array.isArray(value)) return value[0];
  return value;
}

async function handleMcpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readRequestBody(req);
  const sessionId = getSessionId(req);

  try {
    if (sessionId) {
      const runtime = sessions.get(sessionId);
      if (!runtime) {
        writeJson(res, 404, {
          jsonrpc: "2.0",
          error: { code: -32001, message: `Unknown MCP session: ${sessionId}` },
          id: null,
        });
        return;
      }

      await runtime.transport.handleRequest(req, res, body);
      return;
    }

    if (req.method !== "POST" || !isInitializeRequest(body)) {
      writeJson(res, 400, {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Bad Request: initialize must be the first MCP request" },
        id: null,
      });
      return;
    }

    const server = createP2McpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (newSessionId) => {
        sessions.set(newSessionId, { server, transport });
        console.error(`[mcp-http] session initialized: ${newSessionId}`);
      },
    });

    transport.onclose = () => {
      const activeSessionId = transport.sessionId;
      if (activeSessionId) {
        sessions.delete(activeSessionId);
        console.error(`[mcp-http] session closed: ${activeSessionId}`);
      }
      void server.close();
    };

    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (error) {
    console.error("[mcp-http] request error", error);
    if (!res.headersSent) {
      writeJson(res, 500, {
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  }
}

async function main(): Promise<void> {
  const httpServer = createServer(async (req, res) => {
    if (!req.url) {
      writeJson(res, 400, { error: "missing url" });
      return;
    }

    if (req.method === "GET" && req.url === "/healthz") {
      writeJson(res, 200, { ok: true });
      return;
    }

    if (req.url === "/mcp") {
      await handleMcpRequest(req, res);
      return;
    }

    writeJson(res, 404, { error: "not found" });
  });

  httpServer.listen(config.MCP_PORT, config.MCP_HOST, () => {
    console.error(`[mcp-http] listening on http://${config.MCP_HOST}:${config.MCP_PORT}/mcp`);
  });
}

main().catch((error) => {
  console.error("[mcp-http] fatal", error instanceof Error ? error.message : error);
  process.exit(1);
});
