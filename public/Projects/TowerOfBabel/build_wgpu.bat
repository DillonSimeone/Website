@echo off
set "PATH=C:\msys64\mingw64\bin;%PATH%"
cargo build --release || exit /b 1
copy /Y "target\release\babel_gpu.exe" "babel_gpu.exe" >nul
echo Built and copied babel_gpu.exe to project root.
