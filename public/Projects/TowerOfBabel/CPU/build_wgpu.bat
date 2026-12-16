@echo off
set "PATH=C:\msys64\mingw64\bin;%PATH%"
cargo build --release -p babel_wgpu || exit /b 1
copy /Y "target\release\babel_wgpu.exe" "babel_wgpu.exe" >nul
echo Built and copied babel_wgpu.exe to project root.
