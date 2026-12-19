@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "PATH=%PATH%;%USERPROFILE%\.cargo\bin"
set "CARGO_TARGET_DIR=%CD%\target"
set "SENTINEL=%CD%\taskbar-sentinel.exe"
cargo build --release --locked || goto failed
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; Get-Process -Name taskbar-sentinel -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:SENTINEL -and $_.SessionId -eq (Get-Process -Id $PID).SessionId } | ForEach-Object { $_.Kill(); $_.WaitForExit() }" || goto failed
copy /y /b "target\release\taskbar-sentinel.exe" "%SENTINEL%" >nul || goto failed
start "" "%SENTINEL%" || goto failed
popd
exit /b 0
:failed
echo Sentinel update failed. Check the error above and verify Rust is installed.
popd
if /i not "%~1"=="--no-pause" pause
exit /b 1
