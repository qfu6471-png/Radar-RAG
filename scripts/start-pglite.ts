import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const dataDir = path.resolve(process.env["DATA_DIR"] ?? path.join(rootDir, "data"));
const dbDir = process.env["PGLITE_DB_DIR"] ?? "memory://";
const port = Number(process.env["PGLITE_PORT"] ?? "5432");
const host = process.env["PGLITE_HOST"] ?? "127.0.0.1";
const debug = process.env["PGLITE_DEBUG"] === "1";

async function main(): Promise<void> {
  const db = new PGlite(dbDir, {
    extensions: { vector },
  });
  await db.waitReady;
  await db.query("CREATE EXTENSION IF NOT EXISTS vector");

  const server = new PGLiteSocketServer({
    db,
    host,
    port,
    debug,
    inspect: debug,
  });

  await server.start();
  console.log(`PGlite socket server started on ${host}:${port} using ${dbDir}`);

  const shutdown = async (): Promise<void> => {
    await server.stop();
    await db.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  setInterval(() => {
    // Keep the event loop active so the socket server stays up.
  }, 60_000);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
