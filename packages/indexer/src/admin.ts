import { getConfig } from "@p2/shared";
import { getPool, initSchema } from "./database.js";
import { indexDigests } from "./indexer.js";

interface StatsPayload {
  boundaryDate: string;
  documentCount: number;
  chunkCount: number;
  documentsBeforeBoundary: number;
  chunksBeforeBoundary: number;
  earliestReportDate: string | null;
  latestReportDate: string | null;
  conversationCount: number;
  conversationMessageCount: number;
}

function parseArgs(argv: string[]): { command: string; flags: Map<string, string | boolean> } {
  const normalized = argv.filter((token) => token !== "--");
  const [command = "stats", ...rest] = normalized;
  const flags = new Map<string, string | boolean>();

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith("--")) continue;
    const next = rest[index + 1];
    if (next && !next.startsWith("--")) {
      flags.set(token, next);
      index += 1;
      continue;
    }
    flags.set(token, true);
  }

  return { command, flags };
}

async function collectStats(boundaryDate: string): Promise<StatsPayload> {
  await initSchema();
  const db = getPool();
  const [docs, chunks, docsBefore, chunksBefore, range, conversations, messages] = await Promise.all([
    db.query<{ count: string }>(`SELECT count(*)::text AS count FROM indexed_documents`),
    db.query<{ count: string }>(`SELECT count(*)::text AS count FROM indexed_chunks`),
    db.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM indexed_documents WHERE report_date < $1::date`,
      [boundaryDate],
    ),
    db.query<{ count: string }>(
      `
        SELECT count(*)::text AS count
        FROM indexed_chunks c
        JOIN indexed_documents d ON d.doc_id = c.doc_id
        WHERE d.report_date < $1::date
      `,
      [boundaryDate],
    ),
    db.query<{ earliest: string | null; latest: string | null }>(
      `SELECT min(report_date)::text AS earliest, max(report_date)::text AS latest FROM indexed_documents`,
    ),
    db.query<{ count: string }>(`SELECT count(*)::text AS count FROM conversations`),
    db.query<{ count: string }>(`SELECT count(*)::text AS count FROM conversation_messages`),
  ]);

  return {
    boundaryDate,
    documentCount: Number(docs.rows[0]?.count ?? 0),
    chunkCount: Number(chunks.rows[0]?.count ?? 0),
    documentsBeforeBoundary: Number(docsBefore.rows[0]?.count ?? 0),
    chunksBeforeBoundary: Number(chunksBefore.rows[0]?.count ?? 0),
    earliestReportDate: range.rows[0]?.earliest ?? null,
    latestReportDate: range.rows[0]?.latest ?? null,
    conversationCount: Number(conversations.rows[0]?.count ?? 0),
    conversationMessageCount: Number(messages.rows[0]?.count ?? 0),
  };
}

async function pruneBefore(boundaryDate: string, execute: boolean): Promise<void> {
  const before = await collectStats(boundaryDate);
  const plan = {
    action: "prune-before",
    boundaryDate,
    execute,
    deleteDocuments: before.documentsBeforeBoundary,
    deleteChunks: before.chunksBeforeBoundary,
    sql: "DELETE FROM indexed_documents WHERE report_date < $1::date",
    affectsConversations: false,
    affectsConversationMessages: false,
  };

  if (!execute) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const db = getPool();
  await db.query(`DELETE FROM indexed_documents WHERE report_date < $1::date`, [boundaryDate]);
  const after = await collectStats(boundaryDate);
  console.log(JSON.stringify({ ...plan, after }, null, 2));
}

async function rebuildFromStart(execute: boolean): Promise<void> {
  const boundaryDate = getConfig().RAG_DATA_START_DATE;
  const before = await collectStats(boundaryDate);
  const plan = {
    action: "rebuild-from-start",
    boundaryDate,
    execute,
    sql: [
      "TRUNCATE TABLE indexed_chunks, indexed_documents;",
      `Re-index files from ${boundaryDate} and later under data/digests/<YYYY-MM-DD>/*.md`,
    ],
    affectsConversations: false,
    affectsConversationMessages: false,
    before,
  };

  if (!execute) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const db = getPool();
  await db.query("TRUNCATE TABLE indexed_chunks, indexed_documents");
  const indexed = await indexDigests();
  const after = await collectStats(boundaryDate);
  console.log(JSON.stringify({ ...plan, indexed, after }, null, 2));
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const boundaryDate = String(flags.get("--date") ?? getConfig().RAG_DATA_START_DATE);
  const execute = flags.get("--execute") === true;

  if (command == "stats") {
    console.log(JSON.stringify(await collectStats(boundaryDate), null, 2));
    return;
  }

  if (command === "prune-before") {
    await pruneBefore(boundaryDate, execute);
    return;
  }

  if (command === "rebuild-from-start") {
    await rebuildFromStart(execute);
    return;
  }

  throw new Error(`Unsupported command: ${command}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
