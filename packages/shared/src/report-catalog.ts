import path from "node:path";
import type { Lang, ReportType, TopicType } from "./types.js";

const TOPIC_BY_FILE: Record<string, TopicType> = {
  "ai-cli": "cli",
  "ai-agents": "openclaw",
  "ai-trending": "trending",
  "ai-hn": "hn",
  "ai-ph": "ph",
  "ai-arxiv": "arxiv",
  "ai-hf": "hf",
  "ai-community": "community",
  "ai-web": "web",
  "ai-weekly": "cli",
  "ai-monthly": "cli",
};

export function detectLang(filename: string): Lang {
  return filename.endsWith("-en.md") ? "en" : "zh";
}

export function detectReportType(filename: string): ReportType {
  if (filename.startsWith("ai-weekly")) return "weekly";
  if (filename.startsWith("ai-monthly")) return "monthly";
  return "daily";
}

export function detectTopicType(filename: string): TopicType {
  const base = filename.replace(/-en\.md$/, "").replace(/\.md$/, "");
  return TOPIC_BY_FILE[base] ?? "unknown";
}

export function buildDocId(digestPath: string): string {
  const normalized = digestPath.replace(/\\/g, "/");
  return normalized.replace(/^.*?digests\//, "").replace(/\.md$/, "");
}

export function relativeDigestPath(dataDir: string, filepath: string): string {
  return path.relative(dataDir, filepath).replace(/\\/g, "/");
}
