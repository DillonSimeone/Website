@echo off
setlocal
cd /d "%~dp0"
title Speech Bridge :: Diagnostic Benchmark Suite
echo ========================================================================
echo   SPEECH_BRIDGE :: LAPTOP BENCHMARK ^& DIAGNOSTIC REPORT
echo ========================================================================
echo.
if not exist "%~dp0speech-bench.exe" (
    echo [ERROR] speech-bench.exe was not found in %~dp0
    echo         Download the latest SpeechBridge.zip or run Rebuild.bat first.
    pause
    exit /b 1
)
echo Choose benchmark mode:
echo   [1] Fast benchmark       (recommended - CUDA vs CPU, denoisers, near/mid/far mics, speaker sweep)
echo   [2] Exhaustive benchmark (slow - every noise x SNR x mic distance + legacy Whisper baseline)
echo.
set "CHOICE=1"
set /p "CHOICE=Enter 1 or 2 [default 1]: "
set "SUITE=fast"
if "%CHOICE%"=="2" set "SUITE=exhaustive"
echo.
echo Running %SUITE% benchmark... This will generate benchmark_report.html and
echo speech-bridge-best.bat, then open the report in your default browser.
echo.
"%~dp0speech-bench.exe" --suite %SUITE% --report-html "%~dp0benchmark_report.html" --write-best "%~dp0speech-bridge-best.bat"
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Benchmark exited with code %ERRORLEVEL%.
    pause
    exit /b %ERRORLEVEL%
)
echo.
if exist "%~dp0benchmark_report.html" (
    echo [DONE] Opening benchmark_report.html in your default browser...
    start "" "%~dp0benchmark_report.html"
    echo.
    echo Send benchmark_report.html if you want help diagnosing GPU/speed/speaker issues.
    echo Double-click speech-bridge-best.bat to launch Speech Bridge with the winning settings.
)
pause
