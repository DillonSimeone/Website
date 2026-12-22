@echo off
setlocal
rem Keep the pinned Arduino 2 framework separate from global Arduino 3 packages.
set "PLATFORMIO_CORE_DIR=%TEMP%\DeafDoorbell-pio66"
set "PLATFORMIO_BUILD_DIR=%PLATFORMIO_CORE_DIR%\%~1-build"
set "PLATFORMIO_PACKAGES_DIR=%PLATFORMIO_CORE_DIR%\packages"
set "PLATFORMIO_PLATFORMS_DIR=%PLATFORMIO_CORE_DIR%\platforms"
set "pioExe=%USERPROFILE%\.platformio\penv\Scripts\pio.exe"
if not exist "%pioExe%" set "pioExe=pio"
set "image=%PLATFORMIO_BUILD_DIR%\%~2\firmware.bin"

echo Building DeafDoorbell %~1 [%~2]
echo Intermediate image "%image%"
call "%pioExe%" run -e %~2
if errorlevel 1 goto failed
if not exist "%image%" goto failed
if "%~2"=="leader-legacy" (
    copy /y "%image%" "firmware_legacy.bin" >nul || goto failed
    echo Saved "%CD%\firmware_legacy.bin"
)
copy /y "%image%" "firmware.bin" >nul || goto failed
echo Saved "%CD%\firmware.bin"
exit /b 0

:failed
echo BUILD FAILED. Check the errors above. Existing binaries may be outdated.
exit /b 1
