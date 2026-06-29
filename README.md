# Radar-RAG

基于 `agents-radar` 搭建的 Radar + RAG + Chat API + MCP 单仓项目。

## 项目结构

- `apps/radar`: `agents-radar` 采集与日报生成
- `packages/indexer`: Markdown 日报解析、切块、增量索引
- `packages/retrieval`: PostgreSQL 全文检索 + `pgvector` 混合检索
- `packages/rag`: 问答生成、引用整理、会话持久化
- `apps/api`: 内网聊天 / 检索 API
- `apps/mcp`: 提供给 OpenClaw / Hermes 的 MCP 服务
- `ops/systemd`: systemd service / timer 模板
- `scripts`: 初始化和客户端接入示例配置

## 运行数据

运行期数据统一落在 `data/` 下，例如：

- `data/digests/`
- `data/logs/`
- `data/backups/`

## 常用命令

```bash
pnpm install
pnpm bootstrap:radar
pnpm radar:daily
pnpm index
pnpm api
pnpm mcp
```

## 当前目标

本项目用于打通以下链路：

`agents-radar -> 本地索引 -> RAG -> 聊天 API -> MCP -> OpenClaw / Hermes`
