@echo off
setlocal
if "%~1"=="" (
  echo Drop a saved GNM JSON frame onto FitFrame.bat.
  pause
  exit /b 1
)
uv run --no-project --script "%~dp0fit.py" "%~f1"
if errorlevel 1 (
  echo Fitting failed. Check the error above.
) else (
  echo In Facerigger, stop the camera and load "%~dpn1.fit.json".
)
pause
