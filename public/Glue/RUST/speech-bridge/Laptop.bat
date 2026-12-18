@echo off
setlocal
cd /d "%~dp0"
if not exist "speech-bridge.exe" (
    echo Run Rebuild.bat and Setup.bat first.
    pause
    exit /b 1
)
set "SPEECH_BRIDGE_LAPTOP=1"
if /i "%~1"=="cpu" set "SPEECH_BRIDGE_CPU=1"
start "" "%~dp0speech-bridge.exe"
