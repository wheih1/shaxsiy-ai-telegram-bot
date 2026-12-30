@echo off
title D:\N Ko'prigi — Avto-yonishni Yoqish
copy /y "%~dp0pc-bridge-hidden.vbs" "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Antigravity_DN_Bridge.vbs" >nul
call "%~dp0pc-bridge-start.bat"
echo Kompyuter yonganda avtomatik ulanish yoqildi!
timeout /t 3 >nul
