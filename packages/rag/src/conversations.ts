import crypto from "node:crypto";
import { getPool } from "@p2/indexer";

export async function createConversation(): Promise<string> {
  const id = crypto.randomUUID();
  await getPool().query(`INSERT INTO conversations (id) VALUES ($1)`, [id]);
  return id;
}

export async function appendMessage(conversationId: string, role: "user" | "assistant", content: string): Promise<void> {
  await getPool().query(
    `INSERT INTO conversation_messages (conversation_id, role, content) VALUES ($1, $2, $3)`,
    [conversationId, role, content],
  );
}

export async function loadConversation(conversationId: string): Promise<{ role: string; content: string }[]> {
  const result = await getPool().query(
    `
      SELECT role, content
      FROM conversation_messages
      WHERE conversation_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT 10
    `,
    [conversationId],
  );
  return result.rows.reverse().map((row) => ({ role: row.role, content: row.content }));
}
