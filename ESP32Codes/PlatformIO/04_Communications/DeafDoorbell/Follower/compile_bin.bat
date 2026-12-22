@echo off
setlocal
cd /d "%~dp0" || exit /b 1
call "..\shared\compile_firmware.bat" follower esp32c3
set "result=%errorlevel%"
if /i not "%~1"=="--no-pause" pause
exit /b %result%
