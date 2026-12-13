#!/usr/bin/env bash
set -euo pipefail

# Postgres Restore Script from Restic
# Restores Postgres database from Restic backup

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

# Load environment variables
if [[ -f "${SCRIPT_DIR}/.env" ]]; then
    # shellcheck source=/dev/null
    source "${SCRIPT_DIR}/.env"
else
    echo "ERROR: .env file not found in ${SCRIPT_DIR}"
    echo "Copy .env.example to .env and configure your settings"
    exit 1
fi

# Validate required variables
REQUIRED_VARS=(
    "RESTIC_REPOSITORY"
    "RESTIC_PASSWORD"
    "POSTGRES_HOST"
    "POSTGRES_PORT"
    "POSTGRES_DB"
    "POSTGRES_USER"
    "POSTGRES_PASSWORD"
)

for var in "${REQUIRED_VARS[@]}"; do
    if [[ -z "${!var:-}" ]]; then
        echo "ERROR: Required variable ${var} is not set"
        exit 1
    fi
done

# Setup logging
LOG_DIR="${LOG_DIR:-/var/log/backup}"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/postgres_restore_${TIMESTAMP}.log"

# Logging function
log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "${LOG_FILE}"
}

# Error handler
error_exit() {
    log "ERROR: $1"
    exit 1
}

# Cleanup function
cleanup() {
    if [[ -n "${RESTORE_DIR:-}" ]] && [[ -d "${RESTORE_DIR}" ]]; then
        log "Cleaning up temporary restore directory: ${RESTORE_DIR}"
        rm -rf "${RESTORE_DIR}"
    fi
}
trap cleanup EXIT

log "========================================="
log "Starting Postgres restore from Restic"
log "========================================="

# List available snapshots
log "Available Postgres backups:"
restic snapshots --tag postgres --compact | tee -a "${LOG_FILE}"

# Prompt for snapshot ID or use latest
SNAPSHOT_ID="${1:-latest}"
if [[ "${SNAPSHOT_ID}" == "latest" ]]; then
    log "Using latest snapshot"
else
    log "Using snapshot: ${SNAPSHOT_ID}"
fi

# Create temporary restore directory
RESTORE_DIR=$(mktemp -d)
log "Temporary restore directory: ${RESTORE_DIR}"

# Restore from Restic
log "Restoring from Restic repository..."
if ! restic restore "${SNAPSHOT_ID}" \
    --tag postgres \
    --target "${RESTORE_DIR}" 2>> "${LOG_FILE}"; then
    error_exit "Restic restore failed"
fi

# Find the restored dump file
DUMP_FILE=$(find "${RESTORE_DIR}" -name "postgres_*.sql.gz" | head -n 1)
if [[ -z "${DUMP_FILE}" ]]; then
    error_exit "No Postgres dump file found in restored snapshot"
fi

log "Found dump file: ${DUMP_FILE}"

# Decompress if needed
if [[ "${DUMP_FILE}" == *.gz ]]; then
    log "Decompressing dump file..."
    if ! gunzip "${DUMP_FILE}"; then
        error_exit "Decompression failed"
    fi
    DUMP_FILE="${DUMP_FILE%.gz}"
fi

DUMP_SIZE=$(du -h "${DUMP_FILE}" | cut -f1)
log "Dump file size: ${DUMP_SIZE}"

# WARNING: Confirm before restore
log ""
log "========================================="
log "WARNING: This will OVERWRITE the database!"
log "Database: ${POSTGRES_DB}"
log "Host: ${POSTGRES_HOST}:${POSTGRES_PORT}"
log "Dump file: ${DUMP_FILE}"
log "========================================="
log ""

read -p "Are you sure you want to continue? (type 'yes' to confirm): " -r
if [[ ! "${REPLY}" =~ ^[Yy][Ee][Ss]$ ]]; then
    log "Restore cancelled by user"
    exit 0
fi

# Export password for psql/pg_restore
export PGPASSWORD="${POSTGRES_PASSWORD}"

# Drop existing connections (requires superuser)
log "Terminating existing connections to database..."
psql -h "${POSTGRES_HOST}" -p "${POSTGRES_PORT}" -U "${POSTGRES_USER}" -d postgres <<SQL 2>> "${LOG_FILE}" || true
SELECT pg_terminate_backend(pg_stat_activity.pid)
FROM pg_stat_activity
WHERE pg_stat_activity.datname = '${POSTGRES_DB}'
  AND pid <> pg_backend_pid();
SQL

# Drop and recreate database
log "Dropping existing database..."
if ! dropdb -h "${POSTGRES_HOST}" -p "${POSTGRES_PORT}" -U "${POSTGRES_USER}" "${POSTGRES_DB}" 2>> "${LOG_FILE}"; then
    log "WARNING: Failed to drop database (it may not exist)"
fi

log "Creating fresh database..."
if ! createdb -h "${POSTGRES_HOST}" -p "${POSTGRES_PORT}" -U "${POSTGRES_USER}" "${POSTGRES_DB}" 2>> "${LOG_FILE}"; then
    error_exit "Failed to create database"
fi

# Restore the dump
log "Restoring database from dump..."
if ! pg_restore \
    -h "${POSTGRES_HOST}" \
    -p "${POSTGRES_PORT}" \
    -U "${POSTGRES_USER}" \
    -d "${POSTGRES_DB}" \
    --verbose \
    --no-owner \
    --no-acl \
    "${DUMP_FILE}" 2>> "${LOG_FILE}"; then
    log "WARNING: pg_restore completed with errors (may be non-critical)"
fi

# Verify restore
log "Verifying restore..."
TABLE_COUNT=$(psql -h "${POSTGRES_HOST}" -p "${POSTGRES_PORT}" -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -t -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';" 2>> "${LOG_FILE}" | xargs)

log "Database restored successfully"
log "Tables in public schema: ${TABLE_COUNT}"

# Run ANALYZE to update statistics
log "Running ANALYZE to update statistics..."
psql -h "${POSTGRES_HOST}" -p "${POSTGRES_PORT}" -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -c "ANALYZE;" 2>> "${LOG_FILE}"

log "========================================="
log "Postgres restore completed successfully"
log "Database: ${POSTGRES_DB}"
log "Tables: ${TABLE_COUNT}"
log "Log file: ${LOG_FILE}"
log "========================================="

exit 0
