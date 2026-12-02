@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo 找不到 Node.js，請先安裝 https://nodejs.org （LTS 版）& pause & exit /b 1)
if "%PORT%"=="" set PORT=8080
echo 啟動 ESD 管理系統（關閉此視窗即停止）...
node server.js
pause
