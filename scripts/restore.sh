#!/bin/sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <backup_file.dump> [target_db]" >&2
  exit 1
fi

DUMP_FILE="$1"
TARGET_DB="${2:-khusi_erp_restore_verify}"

if [ ! -f "${DUMP_FILE}" ]; then
  echo "ERROR: Dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

echo "Restoring ${DUMP_FILE} into database ${TARGET_DB}..."
psql -d postgres -c "DROP DATABASE IF EXISTS \"${TARGET_DB}\";"
psql -d postgres -c "CREATE DATABASE \"${TARGET_DB}\";"
pg_restore --no-owner --no-acl -d "${TARGET_DB}" "${DUMP_FILE}"
echo "Restore complete into ${TARGET_DB}."
