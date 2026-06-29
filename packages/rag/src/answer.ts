import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { END, START, StateGraph } from "@langchain/langgraph";
import { searchChunks } from "@p2/retrieval";
import {
  applyDataBoundary,
  getDataBoundaryNotice,
  type AnswerResponse,
  type Citation,
  type SearchFilters,
  type SearchResult,
} from "@p2/shared";
import { appendMessage, createConversation, loadConversation } from "./conversations.js";
import { getChatModel } from "./llm.js";

interface GraphState {
  question: string;
  filters: SearchFilters;
  conversationId?: string;
  hits: SearchResult[];
  answer: string;
}

function buildCitations(results: SearchResult[]): Citation[] {
  return results.map((result) => ({
    chunkId: result.chunkId,
    title: result.metadata.title,
    digestPath: result.metadata.digestPath,
    reportDate: result.metadata.reportDate,
    sectionPath: result.metadata.sectionPath,
    score: result.score,
  }));
}

const graph = new StateGraph<GraphState>({
  channels: {
    question: { value: (_, next) => next, default: () => "" },
    filters: { value: (_, next) => next, default: () => ({}) },
    conversationId: { value: (_, next) => next, default: () => undefined },
    hits: { value: (_, next) => next, default: () => [] },
    answer: { value: (_, next) => next, default: () => "" },
  },
})
  .addNode("retrieve", async (state) => ({
    hits: await searchChunks(state.question, { limit: 8, ...state.filters }),
  }))
  .addNode("composeAnswer", async (state) => {
    const conversationId = state.conversationId ?? (await createConversation());
    const history = await loadConversation(conversationId);
    const context = state.hits
      .map(
        (hit, index) =>
          `[${index + 1}] ${hit.metadata.title} (${hit.metadata.reportDate})\nPath: ${hit.metadata.sectionPath.join(" > ") || "root"}\n${hit.content}`,
      )
      .join("\n\n");

    const messages = [
      new SystemMessage(
        "You answer questions about agents-radar digests. Use only the provided context. Do not use inline citation markers like [1] or [2]. Write clean prose, and if context is insufficient, say so clearly. The caller will append the citation list separately.",
      ),
      ...history.map((message) =>
        message.role === "assistant" ? new SystemMessage(message.content) : new HumanMessage(message.content),
      ),
      new HumanMessage(`Question: ${state.question}\n\nContext:\n${context || "No matching context found."}`),
    ];

    const response = await getChatModel().invoke(messages);
    const answer = typeof response.content === "string" ? response.content : JSON.stringify(response.content);
    await appendMessage(conversationId, "user", state.question);
    await appendMessage(conversationId, "assistant", answer);

    return {
      conversationId,
      answer,
    };
  })
  .addEdge(START, "retrieve")
  .addEdge("retrieve", "composeAnswer")
  .addEdge("composeAnswer", END)
  .compile();

export async function answerQuestion(
  question: string,
  filters: SearchFilters = {},
  conversationId?: string,
): Promise<AnswerResponse> {
  const boundary = applyDataBoundary(filters);

  if (boundary.fullyOutOfRange) {
    const scopedConversationId = conversationId ?? (await createConversation());
    const answer = getDataBoundaryNotice();
    await appendMessage(scopedConversationId, "user", question);
    await appendMessage(scopedConversationId, "assistant", answer);
    return {
      conversationId: scopedConversationId,
      answer,
      citations: [],
      usedChunks: [],
      appliedFilters: boundary.filters,
      boundaryNotice: boundary.notice,
    };
  }

  const state = await graph.invoke({
    question,
    filters: boundary.filters,
    conversationId,
    hits: [],
    answer: "",
  });

  return {
    conversationId: state.conversationId ?? "",
    answer: boundary.notice ? `${boundary.notice}\n\n${state.answer}` : state.answer,
    citations: buildCitations(state.hits),
    usedChunks: state.hits,
    appliedFilters: boundary.filters,
    boundaryNotice: boundary.notice,
  };
}
