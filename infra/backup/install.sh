#!/usr/bin/env bash
set -euo pipefail

# Installation script for backup system
# Sets up Restic, configures systemd services, and validates setup

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "========================================="
echo "my-second-brain Backup System Installer"
echo "========================================="
echo ""

# Check if running as root
if [[ $EUID -ne 0 ]]; then
   echo "ERROR: This script must be run as root (use sudo)"
   exit 1
fi

# Detect OS
if [[ -f /etc/os-release ]]; then
    # shellcheck source=/dev/null
    source /etc/os-release
    OS=$ID
else
    echo "ERROR: Cannot detect OS"
    exit 1
fi

echo "Detected OS: ${OS}"
echo ""

# Install dependencies
echo ">>> Installing dependencies..."

case "${OS}" in
    ubuntu|debian)
        apt-get update
        apt-get install -y restic postgresql-client gzip mailutils
        ;;
    centos|rhel|fedora)
        dnf install -y restic postgresql mailx gzip
        ;;
    *)
        echo "WARNING: Unsupported OS. Please install manually:"
        echo "  - restic"
        echo "  - postgresql-client"
        echo "  - gzip"
        echo "  - mailutils (optional)"
        read -p "Continue anyway? (y/N): " -r
        if [[ ! "${REPLY}" =~ ^[Yy]$ ]]; then
            exit 1
        fi
        ;;
esac

# Verify installations
echo ""
echo ">>> Verifying installations..."

MISSING_DEPS=()

if ! command -v restic &> /dev/null; then
    MISSING_DEPS+=("restic")
fi

if ! command -v pg_dump &> /dev/null; then
    MISSING_DEPS+=("postgresql-client")
fi

if ! command -v gzip &> /dev/null; then
    MISSING_DEPS+=("gzip")
fi

if [[ ${#MISSING_DEPS[@]} -gt 0 ]]; then
    echo "ERROR: Missing required dependencies: ${MISSING_DEPS[*]}"
    exit 1
fi

echo "✓ All required dependencies installed"

# Setup environment
echo ""
echo ">>> Setting up environment..."

if [[ ! -f "${SCRIPT_DIR}/.env" ]]; then
    echo "Creating .env from template..."
    cp "${SCRIPT_DIR}/.env.example" "${SCRIPT_DIR}/.env"
    echo "⚠ Please edit ${SCRIPT_DIR}/.env with your configuration"
    read -p "Press Enter to edit now (or Ctrl+C to exit and edit manually)..."
    ${EDITOR:-nano} "${SCRIPT_DIR}/.env"
else
    echo "✓ .env already exists"
fi

# Validate environment
echo ""
echo ">>> Validating environment configuration..."

# shellcheck source=/dev/null
source "${SCRIPT_DIR}/.env"

REQUIRED_VARS=(
    "RESTIC_REPOSITORY"
    "RESTIC_PASSWORD"
    "POSTGRES_PASSWORD"
    "NEO4J_PASSWORD"
)

MISSING_VARS=()
for var in "${REQUIRED_VARS[@]}"; do
    if [[ -z "${!var:-}" ]]; then
        MISSING_VARS+=("${var}")
    fi
done

if [[ ${#MISSING_VARS[@]} -gt 0 ]]; then
    echo "ERROR: Missing required environment variables: ${MISSING_VARS[*]}"
    echo "Please edit ${SCRIPT_DIR}/.env and set these values"
    exit 1
fi

echo "✓ Environment configuration valid"

# Initialize Restic repository
echo ""
echo ">>> Initializing Restic repository..."

if restic snapshots &> /dev/null; then
    echo "✓ Restic repository already initialized"
else
    echo "Initializing new repository at: ${RESTIC_REPOSITORY}"
    if restic init; then
        echo "✓ Repository initialized successfully"
    else
        echo "ERROR: Failed to initialize Restic repository"
        exit 1
    fi
fi

# Create log directory
echo ""
echo ">>> Creating log directory..."

LOG_DIR="${LOG_DIR:-/var/log/backup}"
mkdir -p "${LOG_DIR}"
chmod 755 "${LOG_DIR}"
echo "✓ Log directory created: ${LOG_DIR}"

# Make scripts executable
echo ""
echo ">>> Making scripts executable..."

chmod +x "${SCRIPT_DIR}"/*.sh
echo "✓ Scripts are now executable"

# Setup systemd (optional)
echo ""
read -p "Install systemd timer for automated backups? (y/N): " -r
if [[ "${REPLY}" =~ ^[Yy]$ ]]; then
    echo ">>> Installing systemd service and timer..."

    # Update paths in service file
    SERVICE_FILE="${SCRIPT_DIR}/systemd/my-second-brain-backup.service"
    TIMER_FILE="${SCRIPT_DIR}/systemd/my-second-brain-backup.timer"

    # Replace /opt/my-second-brain with actual path
    INSTALL_PATH=$(cd "${SCRIPT_DIR}/../.." && pwd)

    sed "s|/opt/my-second-brain|${INSTALL_PATH}|g" "${SERVICE_FILE}" > /tmp/my-second-brain-backup.service
    cp "${TIMER_FILE}" /tmp/my-second-brain-backup.timer

    # Install to systemd
    cp /tmp/my-second-brain-backup.service /etc/systemd/system/
    cp /tmp/my-second-brain-backup.timer /etc/systemd/system/

    # Reload and enable
    systemctl daemon-reload
    systemctl enable my-second-brain-backup.timer
    systemctl start my-second-brain-backup.timer

    echo "✓ Systemd timer installed and enabled"
    echo ""
    echo "Timer status:"
    systemctl status my-second-brain-backup.timer --no-pager
    echo ""
    echo "Next run:"
    systemctl list-timers my-second-brain-backup.timer --no-pager
fi

# Test backup (optional)
echo ""
read -p "Run test backup now? (y/N): " -r
if [[ "${REPLY}" =~ ^[Yy]$ ]]; then
    echo ">>> Running test backup..."
    if bash "${SCRIPT_DIR}/backup-all.sh"; then
        echo "✓ Test backup completed successfully"
        echo ""
        echo "Snapshots:"
        restic snapshots --compact
    else
        echo "✗ Test backup failed. Check logs for details."
    fi
fi

# Summary
echo ""
echo "========================================="
echo "Installation Complete!"
echo "========================================="
echo ""
echo "Configuration:"
echo "  - Backup scripts: ${SCRIPT_DIR}"
echo "  - Environment: ${SCRIPT_DIR}/.env"
echo "  - Log directory: ${LOG_DIR}"
echo "  - Repository: ${RESTIC_REPOSITORY}"
echo ""
echo "Manual backup commands:"
echo "  cd ${SCRIPT_DIR}"
echo "  ./backup-all.sh          # Backup everything"
echo "  ./backup-postgres.sh     # Postgres only"
echo "  ./backup-neo4j.sh        # Neo4j only"
echo ""
echo "Restore commands:"
echo "  ./restore-postgres.sh    # Restore Postgres"
echo "  ./restore-neo4j.sh       # Restore Neo4j"
echo ""
echo "Restic commands:"
echo "  restic snapshots         # List all snapshots"
echo "  restic check             # Verify repository"
echo "  restic stats             # Repository statistics"
echo ""
if systemctl is-enabled my-second-brain-backup.timer &> /dev/null; then
    echo "Automated backups:"
    echo "  systemctl status my-second-brain-backup.timer"
    echo "  systemctl list-timers my-second-brain-backup.timer"
    echo "  journalctl -u my-second-brain-backup.service"
fi
echo ""
echo "For more information, see: ${SCRIPT_DIR}/README.md"
echo "========================================="

exit 0
