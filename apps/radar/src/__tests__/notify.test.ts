import { describe, it, expect, afterEach } from "vitest";
import { buildMessage, type Highlights } from "../notify.ts";

const BASE_URL = "https://example.com/radar";

describe("buildMessage", () => {
  const origPagesUrl = process.env["PAGES_URL"];

  afterEach(() => {
    if (origPagesUrl !== undefined) {
      process.env["PAGES_URL"] = origPagesUrl;
    } else {
      delete process.env["PAGES_URL"];
    }
  });

  it("builds an html telegram message with grouped sections", () => {
    const highlights: Highlights = {
      zh: {
        "ai-cli": [
          {
            title: "Claude Code 发布 v1.2.0",
            url: "https://github.com/anthropics/claude-code/releases/tag/v1.2.0",
            summary: "Anthropic 发布新版本并增强 CLI 体验，有助于提升开发效率。",
          },
        ],
      },
      en: {},
    };
    const msg = buildMessage("2026-03-09", ["ai-cli", "ai-cli-en"], BASE_URL, highlights);
    expect(msg).toContain("<b>📡 agents-radar 日报 2026-03-09</b>");
    expect(msg).toContain("<b>AI CLI 工具</b>");
    expect(msg).toContain('<a href="https://github.com/anthropics/claude-code/releases/tag/v1.2.0">【Claude Code 发布 v1.2.0】</a>');
  });

  it("shows weekly and monthly suffix", () => {
    expect(buildMessage("2026-03-09", ["ai-weekly"], BASE_URL)).toContain("周报");
    expect(buildMessage("2026-03-09", ["ai-monthly"], BASE_URL)).toContain("月报");
  });

  it("renders structured highlights with linked title and summary", () => {
    const highlights: Highlights = {
      zh: {
        "ai-cli": [
          {
            title: "Claude Code 发布 v1.2.0",
            url: "https://github.com/anthropics/claude-code/releases/tag/v1.2.0",
            summary: "Anthropic 发布新版本并增强 CLI 体验，有助于提升开发效率。",
          },
        ],
      },
      en: {},
    };
    const msg = buildMessage("2026-03-09", ["ai-cli"], BASE_URL, highlights);
    expect(msg).toContain('<a href="https://github.com/anthropics/claude-code/releases/tag/v1.2.0">【Claude Code 发布 v1.2.0】</a>');
    expect(msg).toContain("Anthropic 发布新版本并增强 CLI 体验，有助于提升开发效率。");
  });

  it("keeps compatibility with legacy string highlights", () => {
    const highlights: Highlights = {
      zh: {
        "ai-cli": ["Claude Code 发布 v1.2.0"],
      },
      en: {},
    };
    const msg = buildMessage("2026-03-09", ["ai-cli"], BASE_URL, highlights);
    expect(msg).toContain("【Claude Code 发布 v1.2.0】");
  });
});
