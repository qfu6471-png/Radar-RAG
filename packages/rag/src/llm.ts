import { ChatOpenAI } from "@langchain/openai";
import { getConfig } from "@p2/shared";

let llm: ChatOpenAI | undefined;

export function getChatModel(): ChatOpenAI {
  if (llm) return llm;
  const config = getConfig();
  llm = new ChatOpenAI({
    apiKey: config.LLM_API_KEY,
    model: config.LLM_MODEL,
    configuration: config.LLM_BASE_URL ? { baseURL: config.LLM_BASE_URL } : undefined,
    temperature: 0.2,
  });
  return llm;
}
