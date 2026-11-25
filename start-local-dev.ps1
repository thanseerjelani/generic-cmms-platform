<#
.SYNOPSIS
    Generic CMMS Platform — Local Native Development Launcher
.DESCRIPTION
    Launches Main Backend, Outbox Publisher, Notification Consumer, and Email Dispatcher
    in separate windows/tabs for native development on Windows.
#>

[CmdletBinding()]
param(
    [switch]$WithFrontend,
    [switch]$DockerInfra
)

$ErrorActionPreference = "Stop"
$RootDir = $PSScriptRoot

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   Generic CMMS Platform — Local Dev Launcher             " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Optionally start Docker infrastructure (RabbitMQ + Mailpit)
if ($DockerInfra) {
    Write-Host "[1/5] Starting RabbitMQ & Mailpit in Docker..." -ForegroundColor Yellow
    docker compose --env-file "$RootDir\.env" -f "$RootDir\deployments\docker-compose\local\docker-compose.yml" up -d rabbitmq mailpit
}

# 2. Check Virtual Environments
$MainBackendVenv = "$RootDir\main-backend\.venv\Scripts\Activate.ps1"
$NotificationVenv = "$RootDir\notification-service\.venv\Scripts\Activate.ps1"

if (-not (Test-Path $MainBackendVenv)) {
    Write-Error "main-backend virtualenv not found at '$MainBackendVenv'. Run 'python -m venv .venv' inside main-backend first."
}

if (-not (Test-Path $NotificationVenv)) {
    Write-Error "notification-service virtualenv not found at '$NotificationVenv'. Run 'python -m venv .venv' inside notification-service first."
}

Write-Host "[2/5] Verified Python virtual environments." -ForegroundColor Green

# 3. Detect Windows Terminal (wt.exe) or standard PowerShell
$HasWT = Get-Command wt.exe -ErrorAction SilentlyContinue

if ($HasWT) {
    Write-Host "[3/5] Windows Terminal detected. Launching tabbed workspace..." -ForegroundColor Green
    
    # Launch tabbed session in Windows Terminal
    $wtArgs = @(
        "-w", "cmms-dev", "new-tab", "--title", "Main Backend API", "-d", "$RootDir\main-backend", "powershell", "-NoExit", "-Command", ".\.venv\Scripts\activate; uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload;",
        ";", "new-tab", "--title", "Outbox Publisher", "-d", "$RootDir\main-backend", "powershell", "-NoExit", "-Command", ".\.venv\Scripts\activate; python -m app.workers.outbox_publisher;",
        ";", "new-tab", "--title", "Notification Consumer", "-d", "$RootDir\notification-service", "powershell", "-NoExit", "-Command", ".\.venv\Scripts\activate; python -m app.workers.event_consumer;",
        ";", "new-tab", "--title", "Email Dispatcher", "-d", "$RootDir\notification-service", "powershell", "-NoExit", "-Command", ".\.venv\Scripts\activate; python -m app.workers.email_dispatcher;"
    )

    if ($WithFrontend) {
        $wtArgs += @(";", "new-tab", "--title", "Web Frontend", "-d", "$RootDir\web-frontend", "powershell", "-NoExit", "-Command", "npm run dev;")
    }

    Start-Process wt.exe -ArgumentList $wtArgs
} else {
    Write-Host "[3/5] Windows Terminal not found. Launching separate PowerShell windows..." -ForegroundColor Yellow

    # Launch separate windows
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\main-backend`"; .\.venv\Scripts\activate; Write-Host '--- Main Backend API (Port 8000) ---' -ForegroundColor Cyan; uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\main-backend`"; .\.venv\Scripts\activate; Write-Host '--- Outbox Publisher Worker ---' -ForegroundColor Yellow; python -m app.workers.outbox_publisher"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\notification-service`"; .\.venv\Scripts\activate; Write-Host '--- Notification Event Consumer ---' -ForegroundColor Magenta; python -m app.workers.event_consumer"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\notification-service`"; .\.venv\Scripts\activate; Write-Host '--- Email Dispatcher Worker ---' -ForegroundColor Green; python -m app.workers.email_dispatcher"

    if ($WithFrontend) {
        Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\web-frontend`"; Write-Host '--- Web Frontend (Port 3000) ---' -ForegroundColor Blue; npm run dev"
    }
}

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "All background services and workers have been launched!" -ForegroundColor Green
Write-Host "  - Main Backend API : http://localhost:8000/api/docs" -ForegroundColor Gray
Write-Host "  - Outbox Publisher : Active (syncs DB -> RabbitMQ)" -ForegroundColor Gray
Write-Host "  - Event Consumer   : Active (syncs RabbitMQ -> Notification DB)" -ForegroundColor Gray
Write-Host "  - Email Dispatcher : Active (dispatches to Mailpit :1025)" -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Cyan
