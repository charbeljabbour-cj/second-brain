#!/bin/bash
# =============================================================================
# My Second Brain - Local Development Setup
# =============================================================================
# This script sets up the local development environment with Docker containers
# for PostgreSQL, Qdrant, and Neo4j.
#
# Usage:
#   ./infra/dev-setup.sh        # Start data stores
#   ./infra/dev-setup.sh stop   # Stop data stores
#   ./infra/dev-setup.sh reset  # Reset all data (destructive!)
#   ./infra/dev-setup.sh logs   # View container logs
# =============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warn() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Check if Docker is running
check_docker() {
    if ! docker info > /dev/null 2>&1; then
        log_error "Docker is not running. Please start Docker and try again."
        exit 1
    fi
}

# Create .env file if it doesn't exist
setup_env() {
    if [ ! -f "$SCRIPT_DIR/.env" ]; then
        log_info "Creating .env file from .env.example..."
        cp "$SCRIPT_DIR/.env.example" "$SCRIPT_DIR/.env"
        log_warn "Please edit infra/.env and add your API keys before running the application."
    fi
}

# Start data stores (postgres, qdrant, neo4j)
start_services() {
    log_info "Starting data store containers..."
    cd "$SCRIPT_DIR"
    docker compose up -d postgres qdrant neo4j

    log_info "Waiting for services to be healthy..."

    # Wait for PostgreSQL
    echo -n "  PostgreSQL: "
    until docker compose exec -T postgres pg_isready -U postgres > /dev/null 2>&1; do
        echo -n "."
        sleep 1
    done
    echo -e " ${GREEN}ready${NC}"

    # Wait for Qdrant
    echo -n "  Qdrant: "
    until curl -s http://localhost:6333/readiness > /dev/null 2>&1; do
        echo -n "."
        sleep 1
    done
    echo -e " ${GREEN}ready${NC}"

    # Wait for Neo4j
    echo -n "  Neo4j: "
    until curl -s http://localhost:7474 > /dev/null 2>&1; do
        echo -n "."
        sleep 1
    done
    echo -e " ${GREEN}ready${NC}"

    log_success "All data stores are running!"
    echo ""
    echo "Connection details:"
    echo "  PostgreSQL: postgresql://postgres:postgres@localhost:5432/my_second_brain"
    echo "  Qdrant:     http://localhost:6333"
    echo "  Neo4j:      bolt://localhost:7687 (browser: http://localhost:7474)"
}

# Stop all containers
stop_services() {
    log_info "Stopping containers..."
    cd "$SCRIPT_DIR"
    docker compose down
    log_success "All containers stopped."
}

# Reset all data (destructive!)
reset_data() {
    log_warn "This will DELETE all data in PostgreSQL, Qdrant, and Neo4j!"
    read -p "Are you sure? (y/N) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        log_info "Stopping containers and removing volumes..."
        cd "$SCRIPT_DIR"
        docker compose down -v
        log_success "All data has been reset."
    else
        log_info "Reset cancelled."
    fi
}

# Show logs
show_logs() {
    cd "$SCRIPT_DIR"
    docker compose logs -f postgres qdrant neo4j
}

# Start Inngest dev server
start_inngest_dev() {
    log_info "Starting Inngest dev server..."
    cd "$SCRIPT_DIR"
    docker compose --profile dev up -d inngest-dev
    log_success "Inngest dev UI available at: http://localhost:8288"
}

# Main
check_docker

case "${1:-start}" in
    start)
        setup_env
        start_services
        ;;
    stop)
        stop_services
        ;;
    reset)
        reset_data
        ;;
    logs)
        show_logs
        ;;
    inngest)
        start_inngest_dev
        ;;
    *)
        echo "Usage: $0 {start|stop|reset|logs|inngest}"
        echo ""
        echo "Commands:"
        echo "  start   - Start PostgreSQL, Qdrant, and Neo4j containers"
        echo "  stop    - Stop all containers"
        echo "  reset   - Remove all containers and volumes (destructive!)"
        echo "  logs    - Follow container logs"
        echo "  inngest - Start Inngest dev server"
        exit 1
        ;;
esac
