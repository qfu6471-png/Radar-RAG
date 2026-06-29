import fs from "node:fs";
import path from "node:path";
import { getConfig } from "@p2/shared";
import { getEmbeddings } from "./embeddings.js";
import { getPool, initSchema } from "./database.js";
import { parseDigestFile } from "./markdown.js";

const EMBEDDING_BATCH_SIZE = 25;
const EMBEDDING_INPUT_MAX_LENGTH = 2000;
const DATE_DIR_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeEmbeddingInput(input: string): string {
  const normalized = input.replace(/\s+/g, " ").trim();
  return normalized.slice(0, EMBEDDING_INPUT_MAX_LENGTH) || "[empty]";
}

async function embedInBatches(inputs: string[]): Promise<number[][]> {
  if (inputs.length === 0) return [];

  const embeddings = getEmbeddings();
  const vectors: number[][] = [];

  for (let index = 0; index < inputs.length; index += EMBEDDING_BATCH_SIZE) {
    const batch = inputs.slice(index, index + EMBEDDING_BATCH_SIZE).map(normalizeEmbeddingInput);
    const batchVectors = await embeddings.embedDocuments(batch);
    vectors.push(...batchVectors);
  }

  return vectors;
}

function collectMarkdownFiles(digestsDir: string, startDate: string): string[] {
  const dateDirs = fs
    .readdirSync(digestsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && DATE_DIR_RE.test(entry.name) && entry.name >= startDate)
    .map((entry) => path.join(digestsDir, entry.name))
    .sort();

  return dateDirs.flatMap((dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => path.join(dir, entry.name))
      .sort(),
  );
}

export async function indexDigests(): Promise<{ indexedDocs: number; indexedChunks: number }> {
  const config = getConfig();
  await initSchema();

  const digestsDir = config.digestsDir;
  if (!fs.existsSync(digestsDir)) {
    return { indexedDocs: 0, indexedChunks: 0 };
  }

  const markdownFiles = collectMarkdownFiles(digestsDir, config.RAG_DATA_START_DATE);
  const db = getPool();
  let indexedDocs = 0;
  let indexedChunks = 0;

  for (const filepath of markdownFiles) {
    const parsed = parseDigestFile(filepath, digestsDir);
    if (!parsed || parsed.reportDate < config.RAG_DATA_START_DATE) continue;

    const current = await db.query<{ content_hash: string }>(
      `SELECT content_hash FROM indexed_documents WHERE doc_id = $1`,
      [parsed.docId],
    );

    if (current.rows[0]?.content_hash === parsed.contentHash) {
      continue;
    }

    const vectors = await embedInBatches(parsed.chunks.map((chunk) => chunk.content));
    const client = await db.connect();

    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM indexed_documents WHERE doc_id = $1`, [parsed.docId]);
      await client.query(
        `
          INSERT INTO indexed_documents
            (doc_id, digest_path, report_date, report_type, topic_type, lang, title, content_hash, issue_url, source_urls)
          VALUES
            ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10::jsonb)
        `,
        [
          parsed.docId,
          parsed.digestPath,
          parsed.reportDate,
          parsed.reportType,
          parsed.topicType,
          parsed.lang,
          parsed.title,
          parsed.contentHash,
          parsed.issueUrl ?? null,
          JSON.stringify(parsed.sourceUrls),
        ],
      );

      for (const [index, chunk] of parsed.chunks.entries()) {
        await client.query(
          `
            INSERT INTO indexed_chunks
              (id, doc_id, chunk_index, content, section_path, content_hash, embedding)
            VALUES
              ($1, $2, $3, $4, $5::jsonb, $6, $7::vector)
          `,
          [
            chunk.id,
            parsed.docId,
            index,
            chunk.content,
            JSON.stringify(chunk.metadata.sectionPath),
            chunk.metadata.contentHash,
            JSON.stringify(vectors[index]),
          ],
        );
      }

      await client.query("COMMIT");
      indexedDocs += 1;
      indexedChunks += parsed.chunks.length;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return { indexedDocs, indexedChunks };
}
