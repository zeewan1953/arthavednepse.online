#!/usr/bin/env pwsh
# Action Nepse - Localhost Launcher for Windows PowerShell

$ErrorActionPreference = "Stop"

Write-Host "`n================================================================"
Write-Host "    📈 Action Nepse - Nepal Stock Exchange Platform"
Write-Host "    Localhost Launcher for Windows (PowerShell)"
Write-Host "================================================================"
Write-Host ""

# Check Python
$pythonPath = Get-Command python -ErrorAction SilentlyContinue
if (-not $pythonPath) {
    Write-Host "❌ Python not found in PATH" -ForegroundColor Red
    Write-Host "Please install Python from https://python.org"
    Read-Host "Press Enter to exit"
    exit 1
}
Write-Host "✅ Python found: $($pythonPath.Source)"
python --version

# Check Node.js
$nodePath = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodePath) {
    Write-Host "⚠️ Node.js not found - Next.js frontend will not work" -ForegroundColor Yellow
    Write-Host "Please install Node.js from https://nodejs.org" -ForegroundColor Yellow
} else {
    Write-Host "✅ Node.js found: $($nodePath.Source)"
    node --version
}

Write-Host "`n================================================================"
Write-Host "Starting Services..."
Write-Host "================================================================"
Write-Host ""

# Start Python Backend
Write-Host "🚀 Starting Python Backend API on http://localhost:8000" -ForegroundColor Green
$backendDir = "D:\Action_Nepse_Backup\nepse-market-depth"
$backendJob = Start-Process -FilePath "python" -ArgumentList "server.py" -WorkingDirectory $backendDir -WindowStyle Normal -PassThru

Start-Sleep -Seconds 3

# Check if backend is running
try {
    $health = Invoke-RestMethod -Uri "http://localhost:8000/health" -ErrorAction Stop
    Write-Host "✅ Backend API is healthy: $($health.status)" -ForegroundColor Green
} catch {
    Write-Host "⚠️ Backend may still be starting..." -ForegroundColor Yellow
}

# Start Next.js Frontend if available
$frontendDir = "D:\Action_Nepse_Backup"
$nextCmd = Join-Path $frontendDir "node_modules\.bin\next.cmd"
if (Test-Path $nextCmd) {
    Write-Host "🌐 Starting Next.js Frontend on http://localhost:3000" -ForegroundColor Green
    $frontendJob = Start-Process -FilePath "npx" -ArgumentList "next dev" -WorkingDirectory $frontendDir -WindowStyle Normal -PassThru
    Start-Sleep -Seconds 5
} else {
    Write-Host "⚠️ Next.js not installed. Frontend will not start." -ForegroundColor Yellow
    Write-Host "   Run 'npm install' in D:\Action_Nepse_Backup to install." -ForegroundColor Yellow
}

Write-Host "`n================================================================"
Write-Host "✅ Action Nepse Services Started!"
Write-Host "================================================================"
Write-Host ""
Write-Host "📊 Backend API:      http://localhost:8000" -ForegroundColor Cyan
Write-Host "📈 Dashboard:        http://localhost:8000/" -ForegroundColor Cyan
Write-Host "🔌 WebSocket:        ws://localhost:8000/ws/depth/{symbol}" -ForegroundColor Cyan
Write-Host "📋 API Symbols:      http://localhost:8000/api/symbols" -ForegroundColor Cyan
Write-Host "📊 API Depth:        http://localhost:8000/api/depth/NABIL" -ForegroundColor Cyan
Write-Host ""

if (Test-Path $nextCmd) {
    Write-Host "🌐 Frontend:         http://localhost:3000" -ForegroundColor Cyan
    Write-Host "📱 Dashboard:        http://localhost:3000/dashboard" -ForegroundColor Cyan
    Write-Host ""
}
Write-Host "Press Ctrl+C to stop all services and exit..." -ForegroundColor Gray

# Wait for user to press Ctrl+C
try {
    while ($true) { Start-Sleep -Seconds 1 }
} finally {
    Write-Host "`n🛑 Stopping services..." -ForegroundColor Yellow
    if ($backendJob) { Stop-Process -Id $backendJob.Id -Force -ErrorAction SilentlyContinue }
    if ($frontendJob) { Stop-Process -Id $frontendJob.Id -Force -ErrorAction SilentlyContinue }
    Get-Process python -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like "*Action Nepse*" } | Stop-Process -Force -ErrorAction SilentlyContinue
    Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like "*Action Nepse*" } | Stop-Process -Force -ErrorAction SilentlyContinue
    Write-Host "✅ All services stopped." -ForegroundColor Green
}