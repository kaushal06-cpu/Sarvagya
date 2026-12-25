#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"

echo "Backing up PostgreSQL database..."
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-sarvagya}" sarvagya \
  | gzip > "$BACKUP_DIR/sarvagya_pg_${TIMESTAMP}.sql.gz"

echo "Creating OpenSearch snapshot registration..."
curl -sf -X PUT "http://127.0.0.1:9200/_snapshot/local_backup" \
  -H "Content-Type: application/json" \
  -d '{"type":"fs","settings":{"location":"/usr/share/opensearch/data/snapshots"}}' || true

curl -sf -X PUT "http://127.0.0.1:9200/_snapshot/local_backup/snap_${TIMESTAMP}?wait_for_completion=true" || true

echo "Backup completed in $BACKUP_DIR"
