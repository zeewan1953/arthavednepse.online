@echo off
chcp 65001 >nul
title Action Nepse - Localhost Launcher

echo.
echo ================================================================
echo    📈 Action Nepse - Nepal Stock Exchange Platform
echo    Localhost Launcher for Windows
echo ================================================================
echo.

REM Check if Python is available
where python >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Python not found in PATH
    echo Please install Python from https://python.org
    pause
    exit /b 1
)

echo ✅ Python found:
python --version

REM Check if Node.js is available
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo ⚠️ Node.js not found - Next.js frontend will not work
    echo Please install Node.js from https://nodejs.org
) else (
    echo ✅ Node.js found:
    node --version
)

echo.
echo ================================================================
echo Starting Services...
echo ================================================================
echo.

REM Start Python Backend Server (Market Depth API)
echo 🚀 Starting Python Backend API on http://localhost:8000
cd /d "D:\Action_Nepse_Backup\nepse-market-depth"
start "Action Nepse - Backend API" cmd /k python server.py

timeout /t 3 /nobreak >nul

REM Try to start Next.js Frontend if node_modules exists
if exist "D:\Action_Nepse_Backup\node_modules\.bin\next.cmd" (
    echo 🌐 Starting Next.js Frontend on http://localhost:3000
    cd /d "D:\Action_Nepse_Backup"
    start "Action Nepse - Frontend" cmd /k npx next dev
) else (
    echo ⚠️ Next.js not installed. Frontend will not start.
    echo    Run 'npm install' in D:\Action_Nepse_Backup to install.
)

echo.
echo ================================================================
echo ✅ Action Nepse Services Started!
echo ================================================================
echo.
echo 📊 Backend API:      http://localhost:8000
echo 📈 Dashboard:        http://localhost:8000/
echo 🔌 WebSocket:        ws://localhost:8000/ws/depth/{symbol}
echo 📋 API Symbols:      http://localhost:8000/api/symbols
echo 📊 API Depth:        http://localhost:8000/api/depth/NABIL
echo.
if exist "D:\Action_Nepse_Backup\node_modules\.bin\next.cmd" (
    echo 🌐 Frontend:         http://localhost:3000
    echo 📱 Dashboard:        http://localhost:3000/dashboard
    echo.
)
echo Press any key to stop all services and exit...
pause >nul

echo.
echo 🛑 Stopping services...
taskkill /f /im python.exe /fi "WINDOWTITLE eq Action Nepse - Backend API" >nul 2>&1
taskkill /f /im node.exe /fi "WINDOWTITLE eq Action Nepse - Frontend" >nul 2>&1
echo ✅ All services stopped.