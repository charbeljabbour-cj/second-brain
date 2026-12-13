# =============================================================================
# My Second Brain - Local Development Setup (Windows PowerShell)
# =============================================================================
# This script sets up the local development environment with Docker containers
# for PostgreSQL, Qdrant, and Neo4j.
#
# Usage:
#   .\infra\dev-setup.ps1           # Start data stores
#   .\infra\dev-setup.ps1 stop      # Stop data stores
#   .\infra\dev-setup.ps1 reset     # Reset all data (destructive!)
#   .\infra\dev-setup.ps1 logs      # View container logs
# =============================================================================

param(
    [Parameter(Position=0)]
    [ValidateSet("start", "stop", "reset", "logs", "inngest")]
    [string]$Command = "start"
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir

function Write-Info { param($Message) Write-Host "[INFO] $Message" -ForegroundColor Blue }
function Write-Success { param($Message) Write-Host "[SUCCESS] $Message" -ForegroundColor Green }
function Write-Warn { param($Message) Write-Host "[WARN] $Message" -ForegroundColor Yellow }
function Write-Err { param($Message) Write-Host "[ERROR] $Message" -ForegroundColor Red }

function Test-Docker {
    try {
        docker info 2>$null | Out-Null
        return $true
    } catch {
        return $false
    }
}

function Initialize-Env {
    $envFile = Join-Path $ScriptDir ".env"
    $envExample = Join-Path $ScriptDir ".env.example"

    if (-not (Test-Path $envFile)) {
        Write-Info "Creating .env file from .env.example..."
        Copy-Item $envExample $envFile
        Write-Warn "Please edit infra\.env and add your API keys before running the application."
    }
}

function Start-Services {
    Write-Info "Starting data store containers..."
    Push-Location $ScriptDir
    try {
        docker compose up -d postgres qdrant neo4j

        Write-Info "Waiting for services to be healthy..."

        # Wait for PostgreSQL
        Write-Host "  PostgreSQL: " -NoNewline
        do {
            Write-Host "." -NoNewline
            Start-Sleep -Seconds 1
            $ready = docker compose exec -T postgres pg_isready -U postgres 2>$null
        } while ($LASTEXITCODE -ne 0)
        Write-Host " ready" -ForegroundColor Green

        # Wait for Qdrant
        Write-Host "  Qdrant: " -NoNewline
        do {
            Write-Host "." -NoNewline
            Start-Sleep -Seconds 1
            try {
                $response = Invoke-WebRequest -Uri "http://localhost:6333/readiness" -UseBasicParsing -ErrorAction SilentlyContinue
                $ready = $response.StatusCode -eq 200
            } catch {
                $ready = $false
            }
        } while (-not $ready)
        Write-Host " ready" -ForegroundColor Green

        # Wait for Neo4j
        Write-Host "  Neo4j: " -NoNewline
        do {
            Write-Host "." -NoNewline
            Start-Sleep -Seconds 1
            try {
                $response = Invoke-WebRequest -Uri "http://localhost:7474" -UseBasicParsing -ErrorAction SilentlyContinue
                $ready = $response.StatusCode -eq 200
            } catch {
                $ready = $false
            }
        } while (-not $ready)
        Write-Host " ready" -ForegroundColor Green

        Write-Success "All data stores are running!"
        Write-Host ""
        Write-Host "Connection details:"
        Write-Host "  PostgreSQL: postgresql://postgres:postgres@localhost:5432/my_second_brain"
        Write-Host "  Qdrant:     http://localhost:6333"
        Write-Host "  Neo4j:      bolt://localhost:7687 (browser: http://localhost:7474)"
    } finally {
        Pop-Location
    }
}

function Stop-Services {
    Write-Info "Stopping containers..."
    Push-Location $ScriptDir
    try {
        docker compose down
        Write-Success "All containers stopped."
    } finally {
        Pop-Location
    }
}

function Reset-Data {
    Write-Warn "This will DELETE all data in PostgreSQL, Qdrant, and Neo4j!"
    $confirmation = Read-Host "Are you sure? (y/N)"

    if ($confirmation -eq 'y' -or $confirmation -eq 'Y') {
        Write-Info "Stopping containers and removing volumes..."
        Push-Location $ScriptDir
        try {
            docker compose down -v
            Write-Success "All data has been reset."
        } finally {
            Pop-Location
        }
    } else {
        Write-Info "Reset cancelled."
    }
}

function Show-Logs {
    Push-Location $ScriptDir
    try {
        docker compose logs -f postgres qdrant neo4j
    } finally {
        Pop-Location
    }
}

function Start-InngestDev {
    Write-Info "Starting Inngest dev server..."
    Push-Location $ScriptDir
    try {
        docker compose --profile dev up -d inngest-dev
        Write-Success "Inngest dev UI available at: http://localhost:8288"
    } finally {
        Pop-Location
    }
}

# Main
if (-not (Test-Docker)) {
    Write-Err "Docker is not running. Please start Docker Desktop and try again."
    exit 1
}

switch ($Command) {
    "start" {
        Initialize-Env
        Start-Services
    }
    "stop" {
        Stop-Services
    }
    "reset" {
        Reset-Data
    }
    "logs" {
        Show-Logs
    }
    "inngest" {
        Start-InngestDev
    }
}
