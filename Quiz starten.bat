@echo off
rem Start aus dem Projektordner. Freunde bekommen das Paket aus "npm run package".
chcp 65001 >nul
title Quizi
cd /d "%~dp0"
if not exist node_modules call npm install || goto fehler
if not exist tools\cloudflared.exe call npm run tools || goto fehler
if not exist dist\server.cjs call npm run build || goto fehler
node dist\server.cjs || goto fehler
exit /b 0
:fehler
pause
exit /b 1
