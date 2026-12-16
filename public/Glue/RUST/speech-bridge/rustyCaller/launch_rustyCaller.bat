@echo off
setlocal
cd /d "%~dp0"
echo Starting rustyCaller UI on http://127.0.0.1:8765 ...
start "" "http://127.0.0.1:8765"
python server.py --port 8765
pause
