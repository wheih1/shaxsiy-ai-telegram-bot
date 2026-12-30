@echo off
title D:\N Telegram Bot Ko'prigi — To'xtatish
echo D:\N va Slaydlar papkasi ko'prigi to'xtatilmoqda...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$pidFile = Join-Path '%~dp0' '.pc-bridge.pid'; if (Test-Path $pidFile) { $p = Get-Content $pidFile; Stop-Process -Id ([int]$p) -Force -ErrorAction SilentlyContinue; Remove-Item $pidFile -Force -ErrorAction SilentlyContinue }; Get-CimInstance Win32_Process -Filter \"Name = 'powershell.exe'\" -ErrorAction SilentlyContinue | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*pc-bridge.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo Ko'prik to'xtatildi!
timeout /t 3 >nul
