export type ReportType = "daily" | "weekly" | "monthly";

export type TopicType =
  | "cli"
  | "openclaw"
  | "trending"
  | "hn"
  | "ph"
  | "arxiv"
  | "hf"
  | "community"
  | "web"
  | "unknown";

export type Lang = "zh" | "en";

export interface SearchFilters {
  dateFrom?: string;
  dateTo?: string;
  reportTypes?: ReportType[];
  topicTypes?: TopicType[];
  lang?: Lang;
  limit?: number;
}

export interface ChunkMetadata {
  docId: string;
  reportDate: string;
  reportType: ReportType;
  topicType: TopicType;
  lang: Lang;
  title: string;
  sectionPath: string[];
  sourceUrls: string[];
  digestPath: string;
  issueUrl?: string;
  contentHash: string;
}

export interface IndexedChunk {
  id: string;
  content: string;
  metadata: ChunkMetadata;
}

export interface SearchResult {
  chunkId: string;
  score: number;
  content: string;
  metadata: ChunkMetadata;
}

export interface Citation {
  chunkId: string;
  title: string;
  digestPath: string;
  reportDate: string;
  sectionPath: string[];
  score: number;
}

export interface AnswerResponse {
  conversationId: string;
  answer: string;
  citations: Citation[];
  usedChunks: SearchResult[];
  appliedFilters: SearchFilters;
  boundaryNotice?: string;
}

export interface McpToolResult {
  summary: string;
  items?: unknown[];
  answer?: string;
  citations?: Citation[];
  appliedFilters?: SearchFilters;
  boundaryNotice?: string;
}
