import Fastify from "fastify";
import { initSchema } from "@p2/indexer";
import { answerQuestion, createConversation, loadConversation } from "@p2/rag";
import { getReport, listReports, searchChunks } from "@p2/retrieval";
import { applyDataBoundary, getConfig, getDataBoundaryNotice } from "@p2/shared";
import { z } from "zod";

const config = getConfig();
const app = Fastify({ logger: true });

const topicTypeSchema = z.enum(["cli", "openclaw", "trending", "hn", "ph", "arxiv", "hf", "community", "web", "unknown"]);
const reportTypeSchema = z.enum(["daily", "weekly", "monthly"]);
const langSchema = z.enum(["zh", "en"]);

const filtersSchema = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  reportTypes: z.array(reportTypeSchema).optional(),
  topicTypes: z.array(topicTypeSchema).optional(),
  lang: langSchema.optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

app.addHook("preHandler", async (request, reply) => {
  if (request.url === "/healthz") return;
  if (request.headers["x-api-key"] !== config.API_KEY) {
    reply.code(401).send({ error: "unauthorized" });
  }
});

app.get("/healthz", async () => ({ ok: true }));

app.post("/v1/search", async (request) => {
  const body = z.object({ query: z.string().min(1), filters: filtersSchema.optional() }).parse(request.body);
  const boundary = applyDataBoundary(body.filters ?? {});
  const hits = await searchChunks(body.query, boundary.filters);
  return { items: hits, appliedFilters: boundary.filters, boundaryNotice: boundary.notice };
});

app.post("/v1/answer", async (request) => {
  const body = z
    .object({
      question: z.string().min(1),
      filters: filtersSchema.optional(),
      conversationId: z.string().uuid().optional(),
    })
    .parse(request.body);

  return answerQuestion(body.question, body.filters ?? {}, body.conversationId);
});

app.post("/v1/conversations", async () => {
  return { conversationId: await createConversation() };
});

app.get("/v1/conversations/:id", async (request) => {
  const params = z.object({ id: z.string() }).parse(request.params);
  return { conversationId: params.id, messages: await loadConversation(params.id) };
});

app.get("/v1/reports", async (request) => {
  const query = z
    .object({
      days: z.coerce.number().int().min(1).max(365).default(7),
      date: z.string().optional(),
      reportType: z.string().optional(),
      lang: langSchema.optional(),
    })
    .parse(request.query);

  if (query.date) {
    if (query.date < config.RAG_DATA_START_DATE) {
      return { items: [], boundaryNotice: getDataBoundaryNotice() };
    }
    return { items: await getReport(query.date, query.reportType ?? "daily", query.lang) };
  }

  return { items: await listReports(query.days, query.reportType, query.lang) };
});

async function main(): Promise<void> {
  await initSchema();
  await app.listen({ host: config.API_HOST, port: config.API_PORT });
}

main().catch((error) => {
  app.log.error(error);
  process.exit(1);
});
