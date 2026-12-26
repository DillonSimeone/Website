@echo off
setlocal
set "PATH=%PATH%;%USERPROFILE%\.cargo\bin"
echo After a Git pull, use Rebuild.bat to replace existing executables.
title Speech Bridge :: 1-Click Offline Setup
echo ========================================================================
echo   SPEECH_BRIDGE :: AUTOMATIC OFFLINE MODEL ^& CUDA RUNTIME INSTALLER
echo ========================================================================
echo.
echo   This will download the portable GPU runtimes and offline AI models
echo   into local runtime\, models\, and piper\ folders (no Python or
echo   system-wide CUDA Toolkit required). Already-downloaded files are skipped.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Setup encountered an issue. Re-run Setup.bat to resume downloads.
    pause
    exit /b %ERRORLEVEL%
)
echo.
if not exist "%~dp0speech-bridge.exe" (
    echo [ERROR] speech-bridge.exe was not found in %~dp0
    echo         Download SpeechBridge.zip or build from source with "cargo build --release".
    pause
    exit /b 1
)
echo [DONE] Speech Bridge is ready! Launching speech-bridge.exe...
echo        TIP: Run speech-bench.exe anytime to find the best settings for your PC.
start "" "%~dp0speech-bridge.exe"
pause
