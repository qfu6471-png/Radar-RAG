import { applyDataBoundary, getConfig, type SearchFilters, type SearchResult } from "@p2/shared";
import { getPool } from "@p2/indexer";
import { getEmbeddings } from "./embeddings.js";

function buildFilterClause(filters: SearchFilters): { sql: string; values: unknown[] } {
  const clauses: string[] = [];
  const values: unknown[] = [];

  if (filters.dateFrom) {
    values.push(filters.dateFrom);
    clauses.push(`d.report_date >= $${values.length}::date`);
  }
  if (filters.dateTo) {
    values.push(filters.dateTo);
    clauses.push(`d.report_date <= $${values.length}::date`);
  }
  if (filters.reportTypes?.length) {
    values.push(filters.reportTypes);
    clauses.push(`d.report_type = ANY($${values.length}::text[])`);
  }
  if (filters.topicTypes?.length) {
    values.push(filters.topicTypes);
    clauses.push(`d.topic_type = ANY($${values.length}::text[])`);
  }
  if (filters.lang) {
    values.push(filters.lang);
    clauses.push(`d.lang = $${values.length}`);
  }

  return {
    sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "",
    values,
  };
}

function mapRowToSearchResult(row: Record<string, unknown>, score = 1): SearchResult {
  return {
    chunkId: String(row.id),
    score: Number(row.score ?? score),
    content: String(row.content),
    metadata: {
      docId: String(row.doc_id),
      reportDate: String(row.report_date),
      reportType: row.report_type as SearchResult["metadata"]["reportType"],
      topicType: row.topic_type as SearchResult["metadata"]["topicType"],
      lang: row.lang as SearchResult["metadata"]["lang"],
      title: String(row.title),
      sectionPath: (row.section_path as string[]) ?? [],
      sourceUrls: (row.source_urls as string[]) ?? [],
      digestPath: String(row.digest_path),
      issueUrl: row.issue_url ? String(row.issue_url) : undefined,
      contentHash: String(row.content_hash),
    },
  };
}

export async function searchChunks(query: string, filters: SearchFilters = {}): Promise<SearchResult[]> {
  const boundary = applyDataBoundary(filters);
  if (boundary.fullyOutOfRange) return [];

  const effectiveFilters = boundary.filters;
  const limit = Math.min(effectiveFilters.limit ?? 8, 20);
  const db = getPool();
  const lexical = buildFilterClause(effectiveFilters);
  const lexicalValues = [...lexical.values, query, limit];
  const lexicalSql = `
    SELECT
      c.id,
      c.content,
      c.section_path,
      d.doc_id,
      d.report_date::text,
      d.report_type,
      d.topic_type,
      d.lang,
      d.title,
      d.digest_path,
      d.issue_url,
      d.source_urls,
      d.content_hash,
      ts_rank(c.tsv, websearch_to_tsquery('simple', $${lexicalValues.length - 1})) AS score
    FROM indexed_chunks c
    JOIN indexed_documents d ON d.doc_id = c.doc_id
    ${lexical.sql}
    ${lexical.sql ? "AND" : "WHERE"} c.tsv @@ websearch_to_tsquery('simple', $${lexicalValues.length - 1})
    ORDER BY score DESC
    LIMIT $${lexicalValues.length}
  `;
  const lexicalResult = await db.query(lexicalSql, lexicalValues);

  const vector = buildFilterClause(effectiveFilters);
  const embedded = await getEmbeddings().embedQuery(query);
  const vectorValues = [...vector.values, JSON.stringify(embedded), limit];
  const vectorSql = `
    SELECT
      c.id,
      c.content,
      c.section_path,
      d.doc_id,
      d.report_date::text,
      d.report_type,
      d.topic_type,
      d.lang,
      d.title,
      d.digest_path,
      d.issue_url,
      d.source_urls,
      d.content_hash,
      1 - (c.embedding <=> $${vectorValues.length - 1}::vector) AS score
    FROM indexed_chunks c
    JOIN indexed_documents d ON d.doc_id = c.doc_id
    ${vector.sql}
    ORDER BY c.embedding <=> $${vectorValues.length - 1}::vector
    LIMIT $${vectorValues.length}
  `;

  let vectorRows: Array<Record<string, unknown>> = [];
  try {
    vectorRows = (await db.query(vectorSql, vectorValues)).rows;
  } catch {
    vectorRows = [];
  }

  const merged = new Map<string, SearchResult>();

  const upsert = (row: Record<string, unknown>, scoreWeight: number): void => {
    const id = String(row.id);
    const baseScore = Number(row.score ?? 0) * scoreWeight;
    const current = merged.get(id);
    const next: SearchResult = {
      chunkId: id,
      score: current ? current.score + baseScore : baseScore,
      content: String(row.content),
      metadata: {
        docId: String(row.doc_id),
        reportDate: String(row.report_date),
        reportType: row.report_type as SearchResult["metadata"]["reportType"],
        topicType: row.topic_type as SearchResult["metadata"]["topicType"],
        lang: row.lang as SearchResult["metadata"]["lang"],
        title: String(row.title),
        sectionPath: (row.section_path as string[]) ?? [],
        sourceUrls: (row.source_urls as string[]) ?? [],
        digestPath: String(row.digest_path),
        issueUrl: row.issue_url ? String(row.issue_url) : undefined,
        contentHash: String(row.content_hash),
      },
    };
    merged.set(id, next);
  };

  lexicalResult.rows.forEach((row: Record<string, unknown>) => upsert(row, 0.55));
  vectorRows.forEach((row) => upsert(row, 0.45));

  return [...merged.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

export async function listReports(days: number, reportType?: string, lang?: string): Promise<SearchResult[]> {
  const db = getPool();
  const values: unknown[] = [days, getConfig().RAG_DATA_START_DATE];
  const filters: string[] = [
    `d.report_date >= CURRENT_DATE - ($1::int || ' days')::interval`,
    `d.report_date >= $2::date`,
  ];

  if (reportType) {
    values.push(reportType);
    filters.push(`d.report_type = $${values.length}`);
  }
  if (lang) {
    values.push(lang);
    filters.push(`d.lang = $${values.length}`);
  }

  const result = await db.query(
    `
      SELECT
        c.id,
        c.content,
        c.section_path,
        d.doc_id,
        d.report_date::text,
        d.report_type,
        d.topic_type,
        d.lang,
        d.title,
        d.digest_path,
        d.issue_url,
        d.source_urls,
        d.content_hash,
        1::float AS score
      FROM indexed_chunks c
      JOIN indexed_documents d ON d.doc_id = c.doc_id
      WHERE ${filters.join(" AND ")}
      ORDER BY d.report_date DESC, c.chunk_index ASC
      LIMIT 50
    `,
    values,
  );

  return result.rows.map((row) => mapRowToSearchResult(row, 1));
}

export async function getReport(date: string, reportType: string, lang?: string): Promise<SearchResult[]> {
  if (date < getConfig().RAG_DATA_START_DATE) {
    return [];
  }

  const db = getPool();
  const values: unknown[] = [date, reportType];
  const filters: string[] = [
    `d.report_date = $1::date`,
    `d.report_type = $2`,
  ];

  if (lang) {
    values.push(lang);
    filters.push(`d.lang = $${values.length}`);
  }

  const result = await db.query(
    `
      SELECT
        c.id,
        c.content,
        c.section_path,
        d.doc_id,
        d.report_date::text,
        d.report_type,
        d.topic_type,
        d.lang,
        d.title,
        d.digest_path,
        d.issue_url,
        d.source_urls,
        d.content_hash,
        1::float AS score
      FROM indexed_chunks c
      JOIN indexed_documents d ON d.doc_id = c.doc_id
      WHERE ${filters.join(" AND ")}
      ORDER BY c.chunk_index ASC
    `,
    values,
  );

  return result.rows.map((row) => mapRowToSearchResult(row, 1));
}
