# P2 Agents Radar Stack

Monorepo for:

- `agents-radar` ingestion in `apps/radar`
- local digest indexing in `packages/indexer`
- RAG retrieval and answer generation in `packages/retrieval` and `packages/rag`
- chat API in `apps/api`
- MCP server in `apps/mcp`

Runtime data lives under `data/`.

## Layout

- `apps/radar`: upstream `agents-radar`, wrapped for server-side scheduling
- `packages/indexer`: digest parsing, chunking, schema init, incremental indexing
- `packages/retrieval`: hybrid search on Postgres + pgvector
- `packages/rag`: LangGraph answer flow and conversation persistence
- `apps/api`: internal chat/search API
- `apps/mcp`: MCP server for OpenClaw/Hermes
- `ops/systemd`: service and timer templates
- `scripts`: bootstrap and client config snippets

## Runtime Commands

```bash
pnpm install
pnpm bootstrap:radar
pnpm radar:daily
pnpm index
pnpm api
pnpm mcp
```

## Current Server Validation

Validated on server `100.93.219.11` with existing `Node v24.14.0`:

- `pnpm install`: passes
- `pnpm typecheck`: passes
- `pnpm bootstrap:radar`: passes and migrates `apps/radar/digests` to `data/digests`
- `pnpm radar:daily`: fails fast when `GITHUB_TOKEN` is missing
- `pnpm index`, `pnpm api`, `pnpm mcp`: fail fast when Postgres is not listening on `127.0.0.1:5432`

## Remaining Server Prerequisites

The code is in place, but two runtime dependencies still need to be provided on the server:

1. A reachable Postgres instance with `pgvector`
2. Real values in `.env` for:
   - `GITHUB_TOKEN`
   - `PRODUCTHUNT_TOKEN`
   - `LLM_API_KEY`
   - `EMBEDDING_API_KEY`
   - `API_KEY`

## OpenClaw / Hermes

- OpenClaw example config: `scripts/openclaw-mcp.json`
- Hermes example config: `scripts/hermes-mcp.yaml`
