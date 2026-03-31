@echo off
REM Iconotheca launcher — starts server.js (public site + APIs) and opens the browser

where node >nul 2>&1
if errorlevel 1 (
    echo ERROR: Node.js is not installed.
    echo Install from https://nodejs.org/ and try again.
    pause
    exit /b 1
)

echo.
echo   Starting Iconotheca on http://localhost:8000
echo   Press Ctrl+C to stop.
echo.

REM Open browser after a short pause
start "" /b cmd /c "timeout /t 2 >nul && start http://localhost:8000"

node "%~dp0server.js"
pause
