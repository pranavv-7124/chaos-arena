@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is needed. Install it from https://nodejs.org and try again. & pause & exit /b)
if not exist dist\server.mjs (call npm install && call npm run build)
start "" http://localhost:3000
node dist\server.mjs
pause
