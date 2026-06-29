import { getConfig, type AnswerResponse, type SearchFilters, type SearchResult } from "@p2/shared";

export interface SearchApiResponse {
  items: SearchResult[];
  appliedFilters: SearchFilters;
  boundaryNotice?: string;
}

export interface ReportsApiResponse {
  items: SearchResult[];
  boundaryNotice?: string;
}

export interface ListReportsParams {
  days?: number;
  date?: string;
  reportType?: string;
  lang?: "zh" | "en";
}

export interface SearchReportsParams extends SearchFilters {
  query: string;
  limit?: number;
}

export interface ReportSearchItem {
  docId: string;
  title: string;
  reportDate: string;
  reportType: SearchResult["metadata"]["reportType"];
  topicType: SearchResult["metadata"]["topicType"];
  lang: SearchResult["metadata"]["lang"];
  digestPath: string;
  issueUrl?: string;
  sourceUrls: string[];
  score: number;
  chunkIds: string[];
  sectionPaths: string[][];
  snippets: string[];
}

export interface SearchReportsResponse {
  items: ReportSearchItem[];
  appliedFilters: SearchFilters;
  boundaryNotice?: string;
}

export class ApiClientError extends Error {
  status?: number;
  details?: unknown;

  constructor(message: string, status?: number, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.details = details;
  }
}

const config = getConfig();

function normalizeUrl(pathname: string): string {
  return `${config.p2ApiBaseUrl}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function fetchJson<T>(pathname: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.p2ApiTimeoutMs);

  try {
    const headers = new Headers(init.headers ?? {});
    headers.set("x-api-key", config.p2ApiKey);
    headers.set("accept", "application/json");

    if (init.body && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }

    const response = await fetch(normalizeUrl(pathname), {
      ...init,
      headers,
      signal: controller.signal,
    });

    const payload = await parseResponseBody(response);
    if (!response.ok) {
      throw new ApiClientError(`P2 API request failed with status ${response.status}`, response.status, payload);
    }

    return payload as T;
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }

    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiClientError(`P2 API request timed out after ${config.p2ApiTimeoutMs}ms`);
    }

    throw new ApiClientError(error instanceof Error ? error.message : "Unknown P2 API error");
  } finally {
    clearTimeout(timeout);
  }
}

function dedupeStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function summarizeSnippet(content: string): string {
  const compact = content.replace(/\s+/g, " ").trim();
  return compact.length > 220 ? `${compact.slice(0, 217)}...` : compact;
}

export function groupSearchResultsByReport(items: SearchResult[]): ReportSearchItem[] {
  const grouped = new Map<string, ReportSearchItem>();

  for (const item of items) {
    const key = item.metadata.docId;
    const current = grouped.get(key);

    if (!current) {
      grouped.set(key, {
        docId: item.metadata.docId,
        title: item.metadata.title,
        reportDate: item.metadata.reportDate,
        reportType: item.metadata.reportType,
        topicType: item.metadata.topicType,
        lang: item.metadata.lang,
        digestPath: item.metadata.digestPath,
        issueUrl: item.metadata.issueUrl,
        sourceUrls: [...item.metadata.sourceUrls],
        score: item.score,
        chunkIds: [item.chunkId],
        sectionPaths: [item.metadata.sectionPath],
        snippets: [summarizeSnippet(item.content)],
      });
      continue;
    }

    current.score = Math.max(current.score, item.score);
    current.chunkIds = dedupeStrings([...current.chunkIds, item.chunkId]);
    current.sourceUrls = dedupeStrings([...current.sourceUrls, ...item.metadata.sourceUrls]);
    current.sectionPaths.push(item.metadata.sectionPath);
    current.snippets = dedupeStrings([...current.snippets, summarizeSnippet(item.content)]).slice(0, 3);
  }

  return [...grouped.values()].sort((a, b) => b.score - a.score);
}

export const p2Api = {
  async searchChunks(query: string, filters: SearchFilters = {}): Promise<SearchApiResponse> {
    return fetchJson<SearchApiResponse>("/v1/search", {
      method: "POST",
      body: JSON.stringify({ query, filters }),
    });
  },

  async answerQuestion(question: string, filters: SearchFilters = {}, conversationId?: string): Promise<AnswerResponse> {
    return fetchJson<AnswerResponse>("/v1/answer", {
      method: "POST",
      body: JSON.stringify({ question, filters, conversationId }),
    });
  },

  async listReports(params: ListReportsParams = {}): Promise<ReportsApiResponse> {
    const search = new URLSearchParams();
    if (params.days !== undefined) search.set("days", String(params.days));
    if (params.date) search.set("date", params.date);
    if (params.reportType) search.set("reportType", params.reportType);
    if (params.lang) search.set("lang", params.lang);
    const queryString = search.toString();
    return fetchJson<ReportsApiResponse>(`/v1/reports${queryString ? `?${queryString}` : ""}`);
  },

  async getReport(date: string, reportType: string, lang?: "zh" | "en"): Promise<ReportsApiResponse> {
    return this.listReports({ date, reportType, lang });
  },

  async searchReports(params: SearchReportsParams): Promise<SearchReportsResponse> {
    const { query, ...filters } = params;
    const response = await this.searchChunks(query, filters);
    return {
      items: groupSearchResultsByReport(response.items),
      appliedFilters: response.appliedFilters,
      boundaryNotice: response.boundaryNotice,
    };
  },
};
