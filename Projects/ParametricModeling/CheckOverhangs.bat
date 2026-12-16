@echo off
setlocal
pushd "%~dp0"
python "00-CommonParts\audit.py" "%~1"
set "result=%errorlevel%"
popd
pause
exit /b %result%
