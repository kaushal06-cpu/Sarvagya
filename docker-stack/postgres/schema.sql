-- Sarvagya PostgreSQL 16 Schema
-- Designed for 100k–1M+ pages and multi-worker SKIP LOCKED dequeueing.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE domains (
  domain TEXT PRIMARY KEY,
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  block_reason TEXT NOT NULL DEFAULT '',
  crawl_delay_ms INTEGER NOT NULL DEFAULT 1200,
  robots_txt TEXT NOT NULL DEFAULT '',
  robots_fetched_at TIMESTAMPTZ,
  page_count INTEGER NOT NULL DEFAULT 0,
  last_crawled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE crawl_frontier (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  url TEXT NOT NULL,
  url_hash CHAR(64) NOT NULL UNIQUE,
  domain TEXT NOT NULL REFERENCES domains(domain) ON DELETE CASCADE,
  priority SMALLINT NOT NULL DEFAULT 50,
  depth SMALLINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'fetching', 'done', 'failed', 'dead', 'blocked')),
  retries SMALLINT NOT NULL DEFAULT 0,
  http_status INTEGER,
  etag TEXT,
  last_modified TEXT,
  error_message TEXT,
  next_recrawl_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_frontier_dequeue ON crawl_frontier (status, priority DESC, next_recrawl_at ASC);
CREATE INDEX idx_frontier_domain ON crawl_frontier (domain, status);

CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  url TEXT NOT NULL,
  url_hash CHAR(64) NOT NULL UNIQUE,
  canonical_url TEXT NOT NULL,
  domain TEXT NOT NULL REFERENCES domains(domain) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  language CHAR(2) NOT NULL CHECK (language IN ('en', 'hi', 'gu')),
  file_type TEXT NOT NULL DEFAULT 'html' CHECK (file_type IN ('html', 'pdf')),
  content_hash CHAR(64) NOT NULL,
  simhash CHAR(16) NOT NULL,
  pagerank DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  spam_score DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  safe_flag BOOLEAN NOT NULL DEFAULT TRUE,
  is_news BOOLEAN NOT NULL DEFAULT FALSE,
  dead BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  crawled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_docs_content_hash ON documents (content_hash);
CREATE INDEX idx_docs_simhash ON documents (simhash);
CREATE INDEX idx_docs_domain ON documents (domain, dead);

CREATE TABLE link_edges (
  id BIGSERIAL PRIMARY KEY,
  source_doc_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  target_url_hash CHAR(64) NOT NULL,
  anchor_text TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_edges_target ON link_edges (target_url_hash);
CREATE INDEX idx_edges_source ON link_edges (source_doc_id);

CREATE TABLE media_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'video', 'news')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  duration TEXT,
  dimensions TEXT,
  language CHAR(2) NOT NULL DEFAULT 'en',
  safe_flag BOOLEAN NOT NULL DEFAULT TRUE,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_media_kind_date ON media_items (kind, published_at DESC);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  history_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE search_history (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query TEXT NOT NULL,
  tab TEXT NOT NULL DEFAULT 'all',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_history_user_time ON search_history (user_id, created_at DESC);

CREATE TABLE query_logs (
  id BIGSERIAL PRIMARY KEY,
  query TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'all',
  result_count INTEGER NOT NULL,
  latency_ms DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_query_logs_time ON query_logs (created_at DESC);

CREATE TABLE takedown_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_url TEXT NOT NULL,
  requester_email TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('copyright', 'privacy', 'malware', 'defamation', 'other')),
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ranking_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  weights JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
