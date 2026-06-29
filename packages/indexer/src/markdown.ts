import fs from "node:fs";
import path from "node:path";
import { Lexer } from "marked";
import {
  buildDocId,
  detectLang,
  detectReportType,
  detectTopicType,
  relativeDigestPath,
  sha256,
  type ChunkMetadata,
  type IndexedChunk,
} from "@p2/shared";

interface ParsedDocument {
  docId: string;
  digestPath: string;
  reportDate: string;
  reportType: ChunkMetadata["reportType"];
  topicType: ChunkMetadata["topicType"];
  lang: ChunkMetadata["lang"];
  title: string;
  issueUrl?: string;
  sourceUrls: string[];
  contentHash: string;
  chunks: IndexedChunk[];
}

function collectUrls(markdown: string): string[] {
  const urls = new Set<string>();
  for (const match of markdown.matchAll(/\((https?:\/\/[^)]+)\)/g)) {
    urls.add(match[1]);
  }
  return [...urls];
}

function splitSectionContent(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];
  if (cleaned.length <= 1200) return [cleaned];

  const paragraphs = cleaned.split(/\n{2,}/g).map((part) => part.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    const next = current ? `${current}\n\n${paragraph}` : paragraph;
    if (next.length > 1200 && current) {
      chunks.push(current);
      current = paragraph;
      continue;
    }
    current = next;
  }

  if (current) chunks.push(current);
  return chunks;
}

export function parseDigestFile(filepath: string, digestsDir: string): ParsedDocument | undefined {
  const filename = path.basename(filepath);
  if (!filename.endsWith(".md")) return undefined;

  const reportDate = path.basename(path.dirname(filepath));
  const markdown = fs.readFileSync(filepath, "utf8");
  const digestPath = relativeDigestPath(digestsDir, filepath);
  const docId = buildDocId(digestPath);
  const titleMatch = markdown.match(/^#\s+(.+)$/m);
  const title = titleMatch?.[1]?.trim() || filename;
  const issueUrl = markdown.match(/https:\/\/github\.com\/[^)\s]+\/issues\/\d+/)?.[0];
  const sourceUrls = collectUrls(markdown);
  const reportType = detectReportType(filename);
  const topicType = detectTopicType(filename);
  const lang = detectLang(filename);
  const contentHash = sha256(markdown);

  const tokens = Lexer.lex(markdown);
  const chunks: IndexedChunk[] = [];
  const sectionPath: string[] = [];
  let chunkIndex = 0;
  let sectionBuffer = "";

  const flushSection = (): void => {
    for (const piece of splitSectionContent(sectionBuffer)) {
      const content = piece.trim();
      if (!content) continue;
      const metadata: ChunkMetadata = {
        docId,
        reportDate,
        reportType,
        topicType,
        lang,
        title,
        sectionPath: [...sectionPath],
        sourceUrls,
        digestPath,
        issueUrl,
        contentHash,
      };
      chunks.push({
        id: `${docId}:${chunkIndex}`,
        content,
        metadata,
      });
      chunkIndex += 1;
    }
    sectionBuffer = "";
  };

  for (const token of tokens) {
    if (token.type === "heading") {
      flushSection();
      const heading = token.text.trim();
      const level = token.depth;
      sectionPath.splice(level - 1);
      sectionPath[level - 1] = heading;
      continue;
    }

    if ("raw" in token && typeof token.raw === "string") {
      sectionBuffer += `${token.raw.trim()}\n\n`;
    }
  }

  flushSection();

  return {
    docId,
    digestPath,
    reportDate,
    reportType,
    topicType,
    lang,
    title,
    issueUrl,
    sourceUrls,
    contentHash,
    chunks,
  };
}
