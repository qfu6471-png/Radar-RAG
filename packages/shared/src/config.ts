import path from "node:path";
import fs from "node:fs";
import dotenv from "dotenv";
import { z } from "zod";
import type { SearchFilters } from "./types.js";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function findWorkspaceRoot(startDir: string): string {
  let current = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(current, "pnpm-workspace.yaml"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return startDir;
    }
    current = parent;
  }
}

dotenv.config({
  path: path.join(findWorkspaceRoot(process.cwd()), ".env"),
  quiet: true,
});

const schema = z.object({
  TZ: z.string().default("Asia/Shanghai"),
  DATA_DIR: z.string().optional(),
  DATABASE_URL: z.string().default("postgresql://127.0.0.1:5432/postgres?sslmode=disable"),
  API_KEY: z.string().default("change-me"),
  RAG_DATA_START_DATE: z.string().regex(ISO_DATE_RE).default("2026-02-23"),
  LLM_PROVIDER: z.string().default("openai-compatible"),
  LLM_MODEL: z.string().default("gpt-4.1-mini"),
  LLM_API_KEY: z.string().optional(),
  LLM_BASE_URL: z.string().optional(),
  EMBEDDING_PROVIDER: z.string().default("openai-compatible"),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  EMBEDDING_API_KEY: z.string().optional(),
  EMBEDDING_BASE_URL: z.string().optional(),
  MCP_HOST: z.string().default("127.0.0.1"),
  MCP_PORT: z.coerce.number().default(8787),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().default(3030),
  P2_API_BASE_URL: z.string().optional(),
  P2_API_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  P2_API_KEY: z.string().optional(),
});

export type AppConfig = z.infer<typeof schema> & {
  digestsDir: string;
  logsDir: string;
  backupsDir: string;
  p2ApiBaseUrl: string;
  p2ApiTimeoutMs: number;
  p2ApiKey: string;
};

let cached: AppConfig | undefined;

export function getConfig(): AppConfig {
  if (cached) return cached;

  const parsed = schema.parse(process.env);
  const workspaceRoot = findWorkspaceRoot(process.cwd());
  const dataDir = path.resolve(parsed.DATA_DIR ?? path.join(workspaceRoot, "data"));
  const defaultApiBaseUrl = `http://${parsed.API_HOST}:${parsed.API_PORT}`;

  cached = {
    ...parsed,
    digestsDir: path.join(dataDir, "digests"),
    logsDir: path.join(dataDir, "logs"),
    backupsDir: path.join(dataDir, "backups"),
    p2ApiBaseUrl: (parsed.P2_API_BASE_URL ?? defaultApiBaseUrl).replace(/\/$/, ""),
    p2ApiTimeoutMs: parsed.P2_API_TIMEOUT_MS,
    p2ApiKey: parsed.P2_API_KEY ?? parsed.API_KEY,
  };

  return cached;
}

export function isIsoDate(value: string | undefined): value is string {
  return typeof value === "string" && ISO_DATE_RE.test(value);
}

export function isBeforeDataStart(date: string | undefined): boolean {
  return isIsoDate(date) && date < getConfig().RAG_DATA_START_DATE;
}

export function getDataBoundaryNotice(): string {
  return `当前 Radar RAG 的正式数据从 ${getConfig().RAG_DATA_START_DATE} 开始，无法保证更早数据的完整性。`;
}

export function applyDataBoundary(filters: SearchFilters = {}): {
  filters: SearchFilters;
  notice?: string;
  fullyOutOfRange: boolean;
} {
  const start = getConfig().RAG_DATA_START_DATE;
  const next: SearchFilters = { ...filters };
  const touched = isBeforeDataStart(filters.dateFrom) || isBeforeDataStart(filters.dateTo);

  if (isIsoDate(next.dateTo) && next.dateTo < start) {
    return {
      filters: { ...next, dateFrom: start },
      notice: getDataBoundaryNotice(),
      fullyOutOfRange: true,
    };
  }

  if (!isIsoDate(next.dateFrom) || next.dateFrom < start) {
    next.dateFrom = start;
  }

  return {
    filters: next,
    notice: touched ? getDataBoundaryNotice() : undefined,
    fullyOutOfRange: false,
  };
}
