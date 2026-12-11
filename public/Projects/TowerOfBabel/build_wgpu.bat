@echo off
set "PATH=C:\msys64\mingw64\bin;%PATH%"
cargo run --release --bin bake_sprites || exit /b 1
cargo build --release --bin babel_gpu || exit /b 1
copy /Y "target\release\babel_gpu.exe" "babel_gpu.exe" >nul
echo Built and copied babel_gpu.exe to project root.
