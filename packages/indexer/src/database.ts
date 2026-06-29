import { Pool } from "pg";
import { getConfig } from "@p2/shared";

let pool: Pool | undefined;

export function getPool(): Pool {
  if (pool) return pool;
  pool = new Pool({
    connectionString: getConfig().DATABASE_URL,
  });
  return pool;
}

export async function initSchema(): Promise<void> {
  const db = getPool();
  const vectorCheck = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector') AS exists`,
  );
  if (!vectorCheck.rows[0]?.exists) {
    await db.query(`CREATE EXTENSION IF NOT EXISTS vector`);
  }
  await db.query(`
    CREATE TABLE IF NOT EXISTS indexed_documents (
      doc_id text PRIMARY KEY,
      digest_path text NOT NULL,
      report_date date NOT NULL,
      report_type text NOT NULL,
      topic_type text NOT NULL,
      lang text NOT NULL,
      title text NOT NULL,
      content_hash text NOT NULL,
      issue_url text,
      source_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS indexed_chunks (
      id text PRIMARY KEY,
      doc_id text NOT NULL REFERENCES indexed_documents(doc_id) ON DELETE CASCADE,
      chunk_index integer NOT NULL,
      content text NOT NULL,
      section_path jsonb NOT NULL DEFAULT '[]'::jsonb,
      content_hash text NOT NULL,
      embedding vector(1536),
      tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED
    )
  `);
  await db.query(`CREATE INDEX IF NOT EXISTS indexed_chunks_doc_idx ON indexed_chunks(doc_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS indexed_chunks_tsv_idx ON indexed_chunks USING GIN(tsv)`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS conversations (
      id text PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS conversation_messages (
      id bigserial PRIMARY KEY,
      conversation_id text NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role text NOT NULL,
      content text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
}
