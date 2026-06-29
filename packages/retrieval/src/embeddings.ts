import { OpenAIEmbeddings } from "@langchain/openai";
import { getConfig } from "@p2/shared";

let embeddings: OpenAIEmbeddings | undefined;

export function getEmbeddings(): OpenAIEmbeddings {
  if (embeddings) return embeddings;
  const config = getConfig();
  embeddings = new OpenAIEmbeddings({
    apiKey: config.EMBEDDING_API_KEY || config.LLM_API_KEY,
    model: config.EMBEDDING_MODEL,
    configuration: config.EMBEDDING_BASE_URL ? { baseURL: config.EMBEDDING_BASE_URL } : undefined,
  });
  return embeddings;
}
