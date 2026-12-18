@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "PATH=%PATH%;%USERPROFILE%\.cargo\bin"
echo Close Speech Bridge and Speech Bench before updating.
cargo build --release --locked --bins --target-dir target
if errorlevel 1 goto failed
for %%B in (speech-bridge speech-bench) do (
    copy /b /y "target\release\%%B.exe" "%%B.exe" >nul || goto failed
    fc /b "target\release\%%B.exe" "%%B.exe" >nul || goto failed
)
echo Both executables updated. Run Setup.bat for missing models or runtimes.
popd
if /i not "%~1"=="--no-pause" pause
exit /b 0

:failed
echo Update incomplete. Check Rust installation, close both programs and retry.
popd
if /i not "%~1"=="--no-pause" pause
exit /b 1
