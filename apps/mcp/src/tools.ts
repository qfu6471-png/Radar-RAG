import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Citation, type SearchResult } from "@p2/shared";
import { ApiClientError, p2Api } from "./api-client.js";

const topicTypeSchema = z.enum(["cli", "openclaw", "trending", "hn", "ph", "arxiv", "hf", "community", "web", "unknown"]);
const reportTypeSchema = z.enum(["daily", "weekly", "monthly"]);
const langSchema = z.enum(["zh", "en"]);

type TopicType = z.infer<typeof topicTypeSchema>;
type ReportType = z.infer<typeof reportTypeSchema>;
type Lang = z.infer<typeof langSchema>;
type ToolConfig = {
  description: string;
  inputSchema: Record<string, z.ZodTypeAny>;
};

type ToolResult =
  | ReturnType<typeof jsonToolResult>
  | ReturnType<typeof errorToolResult>;

interface ListReportsInput {
  days?: number;
  date?: string;
  reportType?: string;
  lang?: Lang;
}

interface GetReportInput {
  date?: string;
  reportType?: string;
  lang?: Lang;
}

interface SearchInput {
  query?: string;
  dateFrom?: string;
  dateTo?: string;
  reportTypes?: ReportType[];
  topicTypes?: TopicType[];
  lang?: Lang;
  limit?: number;
}

interface AnswerInput {
  question?: string;
  conversationId?: string;
  dateFrom?: string;
  dateTo?: string;
  reportTypes?: ReportType[];
  topicTypes?: TopicType[];
  lang?: Lang;
}

function formatChunk(item: SearchResult) {
  return {
    chunkId: item.chunkId,
    score: item.score,
    content: item.content,
    title: item.metadata.title,
    reportDate: item.metadata.reportDate,
    reportType: item.metadata.reportType,
    topicType: item.metadata.topicType,
    lang: item.metadata.lang,
    sectionPath: item.metadata.sectionPath,
    sourceUrls: item.metadata.sourceUrls,
    digestPath: item.metadata.digestPath,
    issueUrl: item.metadata.issueUrl,
    docId: item.metadata.docId,
  };
}

function formatCitation(citation: Citation) {
  return {
    chunkId: citation.chunkId,
    title: citation.title,
    digestPath: citation.digestPath,
    reportDate: citation.reportDate,
    sectionPath: citation.sectionPath,
    score: citation.score,
  };
}

function jsonToolResult(payload: Record<string, unknown>) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

function errorToolResult(toolName: string, error: unknown) {
  const payload = {
    ok: false,
    tool: toolName,
    error:
      error instanceof ApiClientError
        ? {
            message: error.message,
            status: error.status,
            details: error.details,
          }
        : {
            message: error instanceof Error ? error.message : String(error),
          },
  };

  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

function registerMirroredTool<TInput extends object>(
  server: McpServer,
  names: string[],
  config: ToolConfig,
  handler: (input: TInput) => Promise<ToolResult>,
): void {
  for (const name of names) {
    server.registerTool(name, config, handler as never);
  }
}

export function createP2McpServer(): McpServer {
  const server = new McpServer({
    name: "p2-agents-radar-mcp",
    version: "1.2.0",
  });

  registerMirroredTool<ListReportsInput>(
    server,
    ["list_reports", "p2_list_reports"],
    {
      description: "List indexed report chunks from the recent digest window or from one exact report date.",
      inputSchema: {
        days: z.number().int().min(1).max(365).default(7),
        date: z.string().optional(),
        reportType: z.string().optional(),
        lang: langSchema.optional(),
      },
    },
    async ({ days, date, reportType, lang }) => {
      try {
        const response = await p2Api.listReports({ days, date, reportType, lang });
        return jsonToolResult({
          ok: true,
          summary: `Found ${response.items.length} chunks across the requested reports.`,
          items: response.items.map(formatChunk),
          boundaryNotice: response.boundaryNotice,
        });
      } catch (error) {
        return errorToolResult("list_reports", error);
      }
    },
  );

  registerMirroredTool<GetReportInput>(
    server,
    ["get_report", "p2_get_report"],
    {
      description: "Fetch one report by exact date, report type, and optional language.",
      inputSchema: {
        date: z.string(),
        reportType: z.string().default("daily"),
        lang: langSchema.optional(),
      },
    },
    async ({ date, reportType, lang }) => {
      try {
        const response = await p2Api.getReport(String(date), String(reportType ?? "daily"), lang);
        return jsonToolResult({
          ok: true,
          summary: `Found ${response.items.length} chunks for ${date} (${reportType ?? "daily"}).`,
          items: response.items.map(formatChunk),
          boundaryNotice: response.boundaryNotice,
        });
      } catch (error) {
        return errorToolResult("get_report", error);
      }
    },
  );

  registerMirroredTool<SearchInput>(
    server,
    ["search_reports", "p2_search_reports"],
    {
      description: "Search across reports, then group matching chunks into report-level results.",
      inputSchema: {
        query: z.string(),
        dateFrom: z.string().optional(),
        dateTo: z.string().optional(),
        reportTypes: z.array(reportTypeSchema).optional(),
        topicTypes: z.array(topicTypeSchema).optional(),
        lang: langSchema.optional(),
        limit: z.number().int().min(1).max(20).optional(),
      },
    },
    async (input) => {
      try {
        const response = await p2Api.searchReports({ ...input, query: String(input.query ?? "") });
        return jsonToolResult({
          ok: true,
          summary: `Found ${response.items.length} reports matching the query.`,
          items: response.items,
          appliedFilters: response.appliedFilters,
          boundaryNotice: response.boundaryNotice,
        });
      } catch (error) {
        return errorToolResult("search_reports", error);
      }
    },
  );

  registerMirroredTool<SearchInput>(
    server,
    ["search_chunks", "p2_search_chunks"],
    {
      description: "Search indexed digest chunks with date, topic, language, and report-type filters.",
      inputSchema: {
        query: z.string(),
        dateFrom: z.string().optional(),
        dateTo: z.string().optional(),
        reportTypes: z.array(reportTypeSchema).optional(),
        topicTypes: z.array(topicTypeSchema).optional(),
        lang: langSchema.optional(),
        limit: z.number().int().min(1).max(20).optional(),
      },
    },
    async (input) => {
      try {
        const response = await p2Api.searchChunks(String(input.query ?? ""), input);
        return jsonToolResult({
          ok: true,
          summary: `Found ${response.items.length} chunks matching the query.`,
          items: response.items.map(formatChunk),
          appliedFilters: response.appliedFilters,
          boundaryNotice: response.boundaryNotice,
        });
      } catch (error) {
        return errorToolResult("search_chunks", error);
      }
    },
  );

  registerMirroredTool<AnswerInput>(
    server,
    ["answer_question", "p2_answer_question"],
    {
      description: "Answer a question over the indexed digest knowledge base and return citations plus retrieved chunks.",
      inputSchema: {
        question: z.string(),
        conversationId: z.string().optional(),
        dateFrom: z.string().optional(),
        dateTo: z.string().optional(),
        reportTypes: z.array(reportTypeSchema).optional(),
        topicTypes: z.array(topicTypeSchema).optional(),
        lang: langSchema.optional(),
      },
    },
    async ({ question, conversationId, ...filters }) => {
      try {
        const response = await p2Api.answerQuestion(String(question ?? ""), filters, conversationId);
        return jsonToolResult({
          ok: true,
          summary: `Generated answer with ${response.citations.length} citations.`,
          answer: response.answer,
          citations: response.citations.map(formatCitation),
          conversationId: response.conversationId,
          retrievedChunks: response.usedChunks.map(formatChunk),
          usedChunks: response.usedChunks.map(formatChunk),
          appliedFilters: response.appliedFilters,
          boundaryNotice: response.boundaryNotice,
        });
      } catch (error) {
        return errorToolResult("answer_question", error);
      }
    },
  );

  return server;
}
