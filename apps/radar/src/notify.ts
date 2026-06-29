/**
 * Telegram notification — reads manifest.json and sends a message
 * with links to the latest reports. Skips silently if secrets are not set.
 *
 * Required env vars:
 *   TELEGRAM_BOT_TOKEN  — bot token from @BotFather
 *   TELEGRAM_CHAT_ID    — channel/group/user chat ID
 * Optional:
 *   PAGES_URL           — GitHub Pages base URL (defaults to the public deployment)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import dotenv from "dotenv";
import { NOTIFY_LABELS } from "./i18n.ts";
import type { ReportHighlight, ReportHighlightItem, ReportHighlights } from "./prompts-data.ts";

const execFileAsync = promisify(execFile);

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

export interface Highlights {
  zh: ReportHighlights;
  en: ReportHighlights;
  meta?: {
    status: "ok" | "insufficient_balance" | "error";
    error?: string;
  };
}

const PAGES_URL_DEFAULT = "https://duanyytop.github.io/agents-radar";

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function normalizeHighlight(item: ReportHighlight): ReportHighlightItem | null {
  if (typeof item === "string") {
    const title = item.trim();
    return title ? { title, url: "", summary: "" } : null;
  }

  const title = item.title?.trim() ?? "";
  const url = item.url?.trim() ?? "";
  const summary = item.summary?.trim() ?? "";
  if (!title) return null;
  return { title, url, summary };
}

function hasAnyHighlights(highlights: Highlights | null | undefined): boolean {
  if (!highlights) return false;
  return Object.values(highlights.zh ?? {}).some((items) => items.length > 0);
}

function buildGenerationStatusMessage(date: string, status: NonNullable<Highlights["meta"]>["status"]): string {
  const title = `<b>📡 agents-radar 日报 ${escapeHtml(date)}</b>`;
  if (status === "insufficient_balance") {
    return `${title}

LLM 余额不足，今日日报摘要未生成。`;
  }
  return `${title}

今日日报摘要生成失败，请稍后重试。`;
}

function readOpenClawTelegramConfig(): { botToken?: string; chatId?: string } {
  try {
    const configPath = path.join(os.homedir(), ".openclaw", "openclaw.json");
    const raw = fs.readFileSync(configPath, "utf-8");
    const json = JSON.parse(raw) as {
      channels?: { telegram?: { botToken?: string; allowFrom?: string[] } };
    };
    const telegram = json.channels?.telegram;
    return {
      botToken: telegram?.botToken,
      chatId: telegram?.allowFrom?.[0],
    };
  } catch {
    return {};
  }
}

function getTelegramConfig(): { botToken: string; chatId: string; proxyUrl?: string } | null {
  const fallback = readOpenClawTelegramConfig();
  const botToken = process.env["TELEGRAM_BOT_TOKEN"] ?? fallback.botToken ?? "";
  const chatId =
    process.env["TELEGRAM_CHAT_ID"] ??
    process.env["OPENCLAW_TELEGRAM_TARGET"] ??
    fallback.chatId ??
    "";
  if (!botToken || !chatId) {
    return null;
  }

  return {
    botToken,
    chatId,
    proxyUrl:
      process.env["TELEGRAM_PROXY_URL"] ??
      process.env["HTTPS_PROXY"] ??
      process.env["HTTP_PROXY"] ??
      "http://127.0.0.1:7897",
  };
}

function buildTelegramCurlArgs(
  cfg: { botToken: string; chatId: string; proxyUrl?: string },
  text: string,
  proxyUrl?: string,
): string[] {
  const url = `https://api.telegram.org/bot${cfg.botToken}/sendMessage`;
  const args = [
    "-sS",
    "--fail",
    "--http1.1",
    "--max-time",
    "45",
    "-X",
    "POST",
    url,
    "--data-urlencode",
    `chat_id=${cfg.chatId}`,
    "--data-urlencode",
    `text=${text}`,
    "--data-urlencode",
    "parse_mode=HTML",
    "--data-urlencode",
    "disable_web_page_preview=true",
  ];

  if (proxyUrl) {
    args.unshift(proxyUrl);
    args.unshift("--proxy");
  }

  return args;
}

async function sendTelegramMessage(text: string): Promise<void> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    throw new Error("Telegram config not found");
  }

  const transports = [cfg.proxyUrl, undefined].filter(
    (value, index, array): value is string | undefined => array.indexOf(value) === index,
  );
  let lastError: unknown;

  for (const proxyUrl of transports) {
    try {
      await execFileAsync("curl", buildTelegramCurlArgs(cfg, text, proxyUrl));
      return;
    } catch (error) {
      lastError = error;
      const mode = proxyUrl ? `proxy ${proxyUrl}` : "direct";
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[notify] Telegram transport ${mode} failed: ${message}`);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function sendTelegramMessageWithRetry(text: string, attempts = 3): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await sendTelegramMessage(text);
      return;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[notify] Telegram send failed (attempt ${attempt}/${attempts}): ${message}`);
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function chunkSection(section: string, maxLength: number): string[] {
  if (section.length <= maxLength) return [section];

  const parts = section.split("\n\n<a href=");
  if (parts.length === 1) {
    const chunks: string[] = [];
    for (let index = 0; index < section.length; index += maxLength) {
      chunks.push(section.slice(index, index + maxLength));
    }
    return chunks;
  }

  const heading = parts.shift() ?? "";
  const entries = parts.map((part) => `<a href=${part}`);
  const chunks: string[] = [];
  let current = heading;

  for (const entry of entries) {
    const candidate = current ? `${current}\n\n${entry}` : entry;
    if (candidate.length <= maxLength) {
      current = candidate;
      continue;
    }
    if (current) {
      chunks.push(current);
    }
    current = entry;
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

function splitTelegramMessages(text: string, maxLength = 1200): string[] {
  if (text.length <= maxLength) return [text];

  const rawSections = text.split("\n\n<b>");
  const header = rawSections.shift() ?? "";
  const sections = rawSections.map((section) => `<b>${section}`);
  const messages: string[] = [];
  let current = header.trim();

  for (const section of sections) {
    const sectionChunks = chunkSection(section, maxLength);
    for (const sectionChunk of sectionChunks) {
      const candidate = current ? `${current}\n\n${sectionChunk}` : sectionChunk;
      if (candidate.length <= maxLength) {
        current = candidate;
        continue;
      }
      if (current) {
        messages.push(current);
      }
      current = sectionChunk;
    }
  }

  if (current) {
    messages.push(current);
  }

  return messages;
}

async function sendTelegram(text: string): Promise<void> {
  const messages = splitTelegramMessages(text);
  for (const [index, message] of messages.entries()) {
    console.log(`[notify] Sending Telegram chunk ${index + 1}/${messages.length} (${message.length} chars)…`);
    await sendTelegramMessageWithRetry(message);
    if (index < messages.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }
}

export function buildMessage(
  date: string,
  reports: string[],
  pagesUrl?: string,
  highlights?: Highlights | null,
): string {
  const PAGES_URL = (pagesUrl ?? process.env["PAGES_URL"] ?? PAGES_URL_DEFAULT).replace(/\/$/, "");
  const baseReports = reports.filter((r) => !r.endsWith("-en"));
  const isWeekly = baseReports.includes("ai-weekly");
  const isMonthly = baseReports.includes("ai-monthly");

  const icon = isMonthly ? "📆" : isWeekly ? "📅" : "📡";
  const suffix = isMonthly ? "月报" : isWeekly ? "周报" : "日报";
  const lines: string[] = [`<b>${icon} agents-radar ${suffix} ${escapeHtml(date)}</b>`];

  const ordered = [
    ...baseReports.filter((r) => !r.includes("weekly") && !r.includes("monthly")),
    ...baseReports.filter((r) => r.includes("weekly") || r.includes("monthly")),
  ];

  const zhHighlights = highlights?.zh ?? {};

  for (const reportId of ordered) {
    const zhLabel = NOTIFY_LABELS[reportId]?.zh ?? reportId;
    const normalized = (zhHighlights[reportId] ?? [])
      .map((item) => normalizeHighlight(item))
      .filter((item): item is ReportHighlightItem => Boolean(item));

    if (!normalized.length) {
      continue;
    }

    lines.push("");
    lines.push(`<b>${escapeHtml(zhLabel)}</b>`);

    for (const item of normalized) {
      lines.push("");
      if (item.url) {
        lines.push(`<a href="${escapeHtml(item.url)}">【${escapeHtml(item.title)}】</a>`);
      } else {
        lines.push(`【${escapeHtml(item.title)}】`);
      }
      if (item.summary) {
        lines.push(escapeHtml(item.summary));
      }
    }
  }

  return lines.join("\n");
}

async function main(): Promise<void> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    console.log("[notify] Telegram config not found — skipping.");
    return;
  }

  if (!fs.existsSync("manifest.json")) {
    console.log("[notify] manifest.json not found — skipping.");
    return;
  }

  const { dates } = JSON.parse(fs.readFileSync("manifest.json", "utf-8")) as {
    dates: { date: string; reports: string[] }[];
  };

  const latest = dates?.[0];
  if (!latest) {
    console.log("[notify] manifest is empty — skipping.");
    return;
  }
  const { date, reports } = latest;

  let highlights: Highlights | null = null;
  const highlightsPath = path.join("digests", date, "highlights.json");
  if (fs.existsSync(highlightsPath)) {
    try {
      highlights = JSON.parse(fs.readFileSync(highlightsPath, "utf-8")) as Highlights;
    } catch {
      console.log("[notify] Failed to parse highlights.json — sending failure notice.");
    }
  }

  if (highlights?.meta?.status === "insufficient_balance") {
    const text = buildGenerationStatusMessage(date, "insufficient_balance");
    console.log(`[notify] Highlights unavailable for ${date}: insufficient_balance`);
    await sendTelegram(text);
    console.log("[notify] Done!");
    return;
  }

  if (!hasAnyHighlights(highlights)) {
    const text = buildGenerationStatusMessage(date, highlights?.meta?.status ?? "error");
    console.log(`[notify] Highlights unavailable for ${date}: ${highlights?.meta?.status ?? "error"}`);
    await sendTelegram(text);
    console.log("[notify] Done!");
    return;
  }

  const text = buildMessage(date, reports, undefined, highlights);

  console.log(`[notify] Sending Telegram message for ${date} (${reports.length} reports)…`);
  await sendTelegram(text);
  console.log("[notify] Done!");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e: unknown) => {
    console.error("[notify]", e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
