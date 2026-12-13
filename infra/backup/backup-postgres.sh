#!/usr/bin/env bash
set -euo pipefail

# Postgres Backup Script using Restic
# Dumps Postgres database and backs up to Restic repository

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_NAME="postgres_${TIMESTAMP}"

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
LOG_FILE="${LOG_DIR}/postgres_backup_${TIMESTAMP}.log"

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
    if [[ -n "${DUMP_FILE:-}" ]] && [[ -f "${DUMP_FILE}" ]]; then
        log "Cleaning up temporary dump file: ${DUMP_FILE}"
        rm -f "${DUMP_FILE}"
    fi
}
trap cleanup EXIT

log "========================================="
log "Starting Postgres backup: ${BACKUP_NAME}"
log "========================================="

# Create temporary dump directory
DUMP_DIR=$(mktemp -d)
DUMP_FILE="${DUMP_DIR}/${BACKUP_NAME}.sql.gz"

# Export password for pg_dump
export PGPASSWORD="${POSTGRES_PASSWORD}"

log "Creating Postgres dump..."
if ! pg_dump \
    -h "${POSTGRES_HOST}" \
    -p "${POSTGRES_PORT}" \
    -U "${POSTGRES_USER}" \
    -d "${POSTGRES_DB}" \
    --verbose \
    --format=custom \
    --file="${DUMP_FILE%.gz}" 2>> "${LOG_FILE}"; then
    error_exit "pg_dump failed"
fi

# Compress the dump
log "Compressing dump..."
if ! gzip "${DUMP_FILE%.gz}"; then
    error_exit "Compression failed"
fi

DUMP_SIZE=$(du -h "${DUMP_FILE}" | cut -f1)
log "Dump created successfully (${DUMP_SIZE}): ${DUMP_FILE}"

# Initialize Restic repository if it doesn't exist
log "Checking Restic repository..."
if ! restic snapshots &> /dev/null; then
    log "Initializing new Restic repository..."
    if ! restic init; then
        error_exit "Failed to initialize Restic repository"
    fi
fi

# Backup to Restic
log "Backing up to Restic repository: ${RESTIC_REPOSITORY}"
if ! restic backup "${DUMP_FILE}" \
    --tag postgres \
    --tag "$(date +%Y-%m-%d)" \
    --host "$(hostname)" 2>> "${LOG_FILE}"; then
    error_exit "Restic backup failed"
fi

log "Backup completed successfully"

# Apply retention policy
log "Applying retention policy..."
log "  - Keeping last ${RESTIC_KEEP_DAILY:-7} daily snapshots"
log "  - Keeping last ${RESTIC_KEEP_WEEKLY:-4} weekly snapshots"
log "  - Keeping last ${RESTIC_KEEP_MONTHLY:-12} monthly snapshots"
log "  - Keeping last ${RESTIC_KEEP_YEARLY:-2} yearly snapshots"

if ! restic forget \
    --keep-daily "${RESTIC_KEEP_DAILY:-7}" \
    --keep-weekly "${RESTIC_KEEP_WEEKLY:-4}" \
    --keep-monthly "${RESTIC_KEEP_MONTHLY:-12}" \
    --keep-yearly "${RESTIC_KEEP_YEARLY:-2}" \
    --tag postgres \
    --prune 2>> "${LOG_FILE}"; then
    log "WARNING: Retention policy application failed"
fi

# Check repository integrity
log "Checking repository integrity..."
if ! restic check --read-data-subset=5% 2>> "${LOG_FILE}"; then
    log "WARNING: Repository integrity check found issues"
fi

# Get repository stats
log "Repository statistics:"
restic stats --mode raw-data | tee -a "${LOG_FILE}"

log "========================================="
log "Postgres backup completed successfully"
log "Snapshot tags: postgres, $(date +%Y-%m-%d)"
log "Log file: ${LOG_FILE}"
log "========================================="

# Cleanup old log files
find "${LOG_DIR}" -name "postgres_backup_*.log" -mtime +"${LOG_RETENTION_DAYS:-30}" -delete

exit 0
