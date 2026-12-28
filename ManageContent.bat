@echo off
setlocal
title Portfolio Studio
echo.
echo   PORTFOLIO STUDIO  /  Local content manager
echo   Keep this window open while editing. Press Ctrl+C to stop.
echo.
node "%~dp0tools\content-manager\server.js" --open
if errorlevel 1 pause
