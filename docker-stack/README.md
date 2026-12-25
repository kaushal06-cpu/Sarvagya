# Sarvagya — Setup, Architecture & Deployment Guide

This directory contains the complete open-source **Docker Compose** deployment stack for **Sarvagya**:

- **PostgreSQL 16** (`postgres/schema.sql`) — Crawl frontier, domains, robots cache, link graph, users, query logs, takedowns, ranking config.
- **Redis 7** — Query caching, prefix autocomplete, sliding-window rate limits, distributed queues.
- **OpenSearch 2.17** (`opensearch/sarvagya_docs_mapping.json`) — EN/HI/GU analyzers, URL tokenization, edge n-gram autocomplete, `rank_feature` PageRank, zero-downtime alias swaps (`sarvagya_docs_live`).
- **FastAPI** (`services/api/main.py`) — High-throughput search & admin gateway.
- **Scrapy** (`services/crawler/sarvagya_spider.py`) — SSRF-safe crawler obeying `robots.txt`, canonical tags, `noindex`/`nofollow`, SHA-256 + 64-bit SimHash dedup.
- **Next.js** (`services/frontend/`) — Search UI container slot.

## Quick Start (Local Docker)

```bash
export POSTGRES_PASSWORD="change_me_strong_password"
export SARVAGYA_ADMIN_PASSCODE="change_me_admin_passcode"
docker compose up -d
```

Initialize the first versioned index and attach the live alias:

```bash
curl -X PUT "http://127.0.0.1:9200/sarvagya_docs_v1" \
  -H "Content-Type: application/json" \
  -d @opensearch/sarvagya_docs_mapping.json

curl -X POST "http://127.0.0.1:9200/_aliases" \
  -H "Content-Type: application/json" \
  -d '{"actions":[{"add":{"index":"sarvagya_docs_v1","alias":"sarvagya_docs_live"}}]}'
```

## API Reference

- `GET /api/search?q=&tab=&lang=&date=&filetype=&safe=&page=&explain=1` — Ranked results, snippets, instant answers, spelling correction, related searches, and score explanations.
- `GET /api/suggest?q=` — Prefix autocomplete suggestions.
- `POST /api/takedown` — Public URL removal request submission.
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` — Optional accounts with `scrypt` password hashing.
- `GET /api/history`, `PATCH /api/history/settings`, `DELETE /api/history` — User history control.
- `GET /api/admin/overview`, `POST /api/admin/crawl/start`, `POST /api/admin/crawl/pause`, `POST /api/admin/urls`, `POST /api/admin/domains/block`, `PUT /api/admin/ranking`, `POST /api/admin/reindex`, `GET /api/admin/ndcg`, `PATCH /api/admin/takedowns/:id` — Admin console operations.
- `GET /api/health` & `GET /api/metrics` — Readiness checks and p95 latency metrics.

## Horizontal Scaling & Estimated Hosting Cost (100k Pages)

- **Local machine (Docker Compose):** $0/mo (16 GB RAM recommended)
- **Single-node VPS (4 vCPU, 16 GB RAM, 160 GB NVMe):** ~$18–$40/mo
- **Small production cluster (App/DB + OpenSearch node + Crawler workers):** ~$70–$130/mo
- Scale crawlers horizontally with `docker compose up -d --scale crawler=4`.
