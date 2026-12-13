#!/usr/bin/env bash
set -euo pipefail

# Master Backup Script
# Orchestrates backups for all databases (Postgres + Neo4j)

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

# Setup logging
LOG_DIR="${LOG_DIR:-/var/log/backup}"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/backup_all_${TIMESTAMP}.log"

# Logging function
log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "${LOG_FILE}"
}

# Track backup status
POSTGRES_SUCCESS=false
NEO4J_SUCCESS=false
EXIT_CODE=0

log "========================================="
log "Starting complete backup orchestration"
log "========================================="

# Backup Postgres
log ""
log ">>> Starting Postgres backup..."
if bash "${SCRIPT_DIR}/backup-postgres.sh"; then
    log "✓ Postgres backup completed successfully"
    POSTGRES_SUCCESS=true
else
    log "✗ Postgres backup FAILED"
    EXIT_CODE=1
fi

# Backup Neo4j
log ""
log ">>> Starting Neo4j backup..."
if bash "${SCRIPT_DIR}/backup-neo4j.sh"; then
    log "✓ Neo4j backup completed successfully"
    NEO4J_SUCCESS=true
else
    log "✗ Neo4j backup FAILED"
    EXIT_CODE=1
fi

# Summary
log ""
log "========================================="
log "Backup Orchestration Summary"
log "========================================="
log "Postgres: $(${POSTGRES_SUCCESS} && echo '✓ SUCCESS' || echo '✗ FAILED')"
log "Neo4j:    $(${NEO4J_SUCCESS} && echo '✓ SUCCESS' || echo '✗ FAILED')"
log "========================================="

# Optional: Send notification
if [[ -n "${NOTIFICATION_EMAIL:-}" ]]; then
    SUBJECT="Backup Report - $(${POSTGRES_SUCCESS} && ${NEO4J_SUCCESS} && echo 'SUCCESS' || echo 'FAILED')"
    BODY="Backup completed at $(date)\n\nPostgres: $(${POSTGRES_SUCCESS} && echo 'SUCCESS' || echo 'FAILED')\nNeo4j: $(${NEO4J_SUCCESS} && echo 'SUCCESS' || echo 'FAILED')\n\nSee ${LOG_FILE} for details."

    if command -v mail &> /dev/null; then
        echo -e "${BODY}" | mail -s "${SUBJECT}" "${NOTIFICATION_EMAIL}"
        log "Notification sent to ${NOTIFICATION_EMAIL}"
    elif command -v sendmail &> /dev/null; then
        echo -e "Subject: ${SUBJECT}\n\n${BODY}" | sendmail "${NOTIFICATION_EMAIL}"
        log "Notification sent to ${NOTIFICATION_EMAIL}"
    else
        log "WARNING: No mail command found. Skipping email notification."
    fi
fi

# Cleanup old log files
find "${LOG_DIR}" -name "backup_all_*.log" -mtime +"${LOG_RETENTION_DAYS:-30}" -delete

if [[ ${EXIT_CODE} -eq 0 ]]; then
    log "All backups completed successfully"
else
    log "Some backups failed. Check individual logs for details."
fi

exit ${EXIT_CODE}
