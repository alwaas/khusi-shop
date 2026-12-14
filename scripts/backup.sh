#!/bin/sh
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/khusi_erp_${TIMESTAMP}.dump"

mkdir -p "${BACKUP_DIR}"
echo "[$(date -Iseconds)] Starting PostgreSQL backup -> ${OUT_FILE}"

pg_dump -Fc --no-owner --no-acl -f "${OUT_FILE}"

if [ ! -s "${OUT_FILE}" ]; then
  echo "[$(date -Iseconds)] ERROR: Backup file is empty!" >&2
  exit 1
fi

echo "[$(date -Iseconds)] Backup created successfully ($(wc -c < "${OUT_FILE}") bytes)"

# Prune backups older than retention period
find "${BACKUP_DIR}" -type f -name "khusi_erp_*.dump" -mtime "+${RETENTION_DAYS}" -delete
echo "[$(date -Iseconds)] Backup retention cleanup complete (${RETENTION_DAYS} days)"
