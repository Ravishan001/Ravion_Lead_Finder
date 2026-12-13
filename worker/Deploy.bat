@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   Ravion Lead Finder - Cloudflare Worker deploy
echo.
where node >nul 2>nul || (echo Node.js install karala nae. https://nodejs.org eken install karanna. & pause & exit /b 1)
if not exist node_modules (echo npm install karanawa... & call npm install)
node scripts\deploy.mjs
pause
