#!/usr/bin/env bash
set -euo pipefail

# Neo4j Restore Script from Restic
# Restores Neo4j database from Restic backup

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
LOG_FILE="${LOG_DIR}/neo4j_restore_${TIMESTAMP}.log"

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
log "Starting Neo4j restore from Restic"
log "========================================="

# List available snapshots
log "Available Neo4j backups:"
restic snapshots --tag neo4j --compact | tee -a "${LOG_FILE}"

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
    --tag neo4j \
    --target "${RESTORE_DIR}" 2>> "${LOG_FILE}"; then
    error_exit "Restic restore failed"
fi

# Find the restored dump file
DUMP_FILE=$(find "${RESTORE_DIR}" -name "neo4j_*.cypher.gz" -o -name "neo4j_*.dump.gz" | head -n 1)
if [[ -z "${DUMP_FILE}" ]]; then
    error_exit "No Neo4j dump file found in restored snapshot"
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
log "Neo4j Host: ${NEO4J_HOST}:${NEO4J_HTTP_PORT}"
log "Dump file: ${DUMP_FILE}"
log "========================================="
log ""

read -p "Are you sure you want to continue? (type 'yes' to confirm): " -r
if [[ ! "${REPLY}" =~ ^[Yy][Ee][Ss]$ ]]; then
    log "Restore cancelled by user"
    exit 0
fi

NEO4J_URI="neo4j://${NEO4J_HOST}:${NEO4J_BOLT_PORT:-7687}"

# Check if cypher-shell is available
if ! command -v cypher-shell &> /dev/null; then
    error_exit "cypher-shell not found. Please install Neo4j command-line tools."
fi

# Determine dump type
if [[ "${DUMP_FILE}" == *.cypher ]]; then
    # Cypher statements export
    log "Detected Cypher statements dump"

    # Clear existing database
    log "Clearing existing database..."
    if ! cypher-shell \
        -a "${NEO4J_URI}" \
        -u "${NEO4J_USER}" \
        -p "${NEO4J_PASSWORD}" \
        "MATCH (n) DETACH DELETE n" 2>> "${LOG_FILE}"; then
        error_exit "Failed to clear existing database"
    fi

    # Import Cypher statements
    log "Importing Cypher statements..."
    if ! cypher-shell \
        -a "${NEO4J_URI}" \
        -u "${NEO4J_USER}" \
        -p "${NEO4J_PASSWORD}" \
        --file "${DUMP_FILE}" 2>> "${LOG_FILE}"; then
        error_exit "Failed to import Cypher statements"
    fi

elif [[ "${DUMP_FILE}" == *.dump ]]; then
    # neo4j-admin dump format
    log "Detected neo4j-admin dump format"

    # This requires access to the Neo4j container
    CONTAINER_NAME="${NEO4J_CONTAINER_NAME:-neo4j}"

    if ! docker ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
        error_exit "Neo4j container '${CONTAINER_NAME}' not found"
    fi

    log "Found Neo4j container: ${CONTAINER_NAME}"

    # Stop Neo4j
    log "Stopping Neo4j..."
    if ! docker exec "${CONTAINER_NAME}" neo4j stop 2>> "${LOG_FILE}"; then
        log "WARNING: Failed to stop Neo4j (may already be stopped)"
    fi

    # Copy dump file to container
    CONTAINER_DUMP_PATH="/tmp/restore_${TIMESTAMP}.dump"
    log "Copying dump file to container..."
    if ! docker cp "${DUMP_FILE}" "${CONTAINER_NAME}:${CONTAINER_DUMP_PATH}"; then
        error_exit "Failed to copy dump file to container"
    fi

    # Load dump using neo4j-admin
    log "Loading dump with neo4j-admin..."
    if ! docker exec "${CONTAINER_NAME}" \
        neo4j-admin database load neo4j \
        --from-path=/tmp \
        --overwrite-destination=true \
        "restore_${TIMESTAMP}.dump" 2>> "${LOG_FILE}"; then
        error_exit "Failed to load dump with neo4j-admin"
    fi

    # Start Neo4j
    log "Starting Neo4j..."
    if ! docker exec "${CONTAINER_NAME}" neo4j start 2>> "${LOG_FILE}"; then
        error_exit "Failed to start Neo4j"
    fi

    # Wait for Neo4j to be ready
    log "Waiting for Neo4j to be ready..."
    RETRY_COUNT=0
    MAX_RETRIES=30
    while ! cypher-shell \
        -a "${NEO4J_URI}" \
        -u "${NEO4J_USER}" \
        -p "${NEO4J_PASSWORD}" \
        "RETURN 1" &> /dev/null; do
        RETRY_COUNT=$((RETRY_COUNT + 1))
        if [[ ${RETRY_COUNT} -ge ${MAX_RETRIES} ]]; then
            error_exit "Neo4j did not start within expected time"
        fi
        sleep 2
    done

    log "Neo4j is ready"

    # Cleanup container temp file
    docker exec "${CONTAINER_NAME}" rm -f "${CONTAINER_DUMP_PATH}" || true

else
    error_exit "Unknown dump file format: ${DUMP_FILE}"
fi

# Verify restore
log "Verifying restore..."
NODE_COUNT=$(cypher-shell \
    -a "${NEO4J_URI}" \
    -u "${NEO4J_USER}" \
    -p "${NEO4J_PASSWORD}" \
    --format plain \
    "MATCH (n) RETURN count(n) AS count" 2>> "${LOG_FILE}" | tail -n 1 | xargs)

REL_COUNT=$(cypher-shell \
    -a "${NEO4J_URI}" \
    -u "${NEO4J_USER}" \
    -p "${NEO4J_PASSWORD}" \
    --format plain \
    "MATCH ()-[r]->() RETURN count(r) AS count" 2>> "${LOG_FILE}" | tail -n 1 | xargs)

log "Database restored successfully"
log "Nodes: ${NODE_COUNT}"
log "Relationships: ${REL_COUNT}"

log "========================================="
log "Neo4j restore completed successfully"
log "Nodes: ${NODE_COUNT}"
log "Relationships: ${REL_COUNT}"
log "Log file: ${LOG_FILE}"
log "========================================="

exit 0
