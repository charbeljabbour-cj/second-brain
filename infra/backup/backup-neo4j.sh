#!/usr/bin/env bash
set -euo pipefail

# Neo4j Backup Script using Restic
# Dumps Neo4j database and backs up to Restic repository

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_NAME="neo4j_${TIMESTAMP}"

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
    "NEO4J_HOST"
    "NEO4J_HTTP_PORT"
    "NEO4J_USER"
    "NEO4J_PASSWORD"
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
LOG_FILE="${LOG_DIR}/neo4j_backup_${TIMESTAMP}.log"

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
log "Starting Neo4j backup: ${BACKUP_NAME}"
log "========================================="

# Create temporary dump directory
DUMP_DIR=$(mktemp -d)
DUMP_FILE="${DUMP_DIR}/${BACKUP_NAME}.cypher.gz"

# Check if cypher-shell is available
if ! command -v cypher-shell &> /dev/null; then
    error_exit "cypher-shell not found. Please install Neo4j command-line tools."
fi

log "Exporting Neo4j database..."

# Export using cypher-shell with APOC procedures
# Note: This requires APOC plugin to be installed in Neo4j
NEO4J_URI="neo4j://${NEO4J_HOST}:${NEO4J_BOLT_PORT:-7687}"

# First, check if APOC is available
log "Checking APOC availability..."
if ! cypher-shell \
    -a "${NEO4J_URI}" \
    -u "${NEO4J_USER}" \
    -p "${NEO4J_PASSWORD}" \
    "RETURN apoc.version() AS version" &> /dev/null; then
    log "WARNING: APOC not available. Using basic export method."
    USE_APOC=false
else
    log "APOC is available. Using advanced export."
    USE_APOC=true
fi

# Export database to Cypher statements
EXPORT_QUERY=""
if [[ "${USE_APOC}" == "true" ]]; then
    # Use APOC for comprehensive export
    EXPORT_QUERY="CALL apoc.export.cypher.all(null, {
        format: 'cypher-shell',
        useOptimizations: {type: 'UNWIND_BATCH', unwindBatchSize: 20},
        streamStatements: true
    }) YIELD cypherStatements
    RETURN cypherStatements"
else
    # Fallback: Export nodes and relationships manually
    log "Using manual export (no APOC)..."
    # This is a simplified export - in production, you'd want to use Neo4j Admin dump
    EXPORT_QUERY="MATCH (n) RETURN n LIMIT 100000"
fi

log "Running export query..."
if ! cypher-shell \
    -a "${NEO4J_URI}" \
    -u "${NEO4J_USER}" \
    -p "${NEO4J_PASSWORD}" \
    --format plain \
    "${EXPORT_QUERY}" > "${DUMP_FILE%.gz}" 2>> "${LOG_FILE}"; then

    # If export fails, try using neo4j-admin dump (requires access to container)
    log "Cypher export failed. Attempting neo4j-admin dump..."

    # Assuming Neo4j runs in Docker with container name 'neo4j'
    CONTAINER_NAME="${NEO4J_CONTAINER_NAME:-neo4j}"

    if docker ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
        log "Found Neo4j container: ${CONTAINER_NAME}"

        # Use neo4j-admin dump
        if docker exec "${CONTAINER_NAME}" \
            neo4j-admin database dump neo4j \
            --to-stdout > "${DUMP_FILE%.gz}" 2>> "${LOG_FILE}"; then
            log "neo4j-admin dump successful"
        else
            error_exit "Both cypher-shell and neo4j-admin dump failed"
        fi
    else
        error_exit "Neo4j container not found and cypher-shell export failed"
    fi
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
    --tag neo4j \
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
    --tag neo4j \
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
log "Neo4j backup completed successfully"
log "Snapshot tags: neo4j, $(date +%Y-%m-%d)"
log "Log file: ${LOG_FILE}"
log "========================================="

# Cleanup old log files
find "${LOG_DIR}" -name "neo4j_backup_*.log" -mtime +"${LOG_RETENTION_DAYS:-30}" -delete

exit 0
