@echo off
setlocal
cd /d "%~dp0"
echo C3Bench - close serial monitors before testing.
set "PY=F:\.platformio\penv\Scripts\python.exe"
if not exist "%PY%" set "PY=%USERPROFILE%\.platformio\penv\Scripts\python.exe"
if not exist "%PY%" set "PY=python"
"%PY%" -B "_tooling\bench\run.py"
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
