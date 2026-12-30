@echo off
title D:\N Ko'prigi — Avto-yonishni O'chirish
del /f /q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Antigravity_DN_Bridge.vbs" 2>nul
call "%~dp0pc-bridge-stop.bat"
echo Kompyuter yonganda avtomatik ulanish o'chirildi. Qayta yoqish uchun pc-bridge-autostart-on.bat ni bosing.
timeout /t 3 >nul
