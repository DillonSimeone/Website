# Singularity Shader Wallpaper & Screensaver (Rust + wgpu)

A lightweight, GPU-accelerated shader wallpaper and Windows screensaver engine written in Rust (`wgpu` + raw Win32 `HWND`).

## Features
- **Live Desktop Wallpaper (`Progman` / `WorkerW`)**: Renders behind desktop icons on both Windows 11 24H2+ (`WS_EX_NOREDIRECTIONBITMAP` layered `SHELLDLL_DefView`) and classic Windows 10/11 desktop hierarchies.
- **Per-Monitor Independent Viewports**: Each connected monitor runs its own centered singularity viewport and pauses independently when covered.
- **Hybrid Raymarched + Compute Singularity**:
  - Compute shader (`shaders/particles.wgsl`) simulates 16,384 infalling matter particles spiraling into the event horizon with tidal stretching.
  - Fragment shader (`shaders/singularity.wgsl`) renders gravitational lensing, Einstein-ring starfield warping, Doppler-beamed accretion disk, and event horizon core into an HDR buffer.
  - Tone-mapping blit (`shaders/blit.wgsl`) applies ACES Filmic tone mapping and anti-banding dither.
- **Power & Occlusion Optimization**:
  - Pauses rendering per monitor when a maximized or fullscreen window covers >= 95% of the monitor (`DwmGetWindowAttribute` cloaked and extended frame bounds aware).
  - Pauses on Windows session lock (`Win + L`), display sleep, and Windows Battery Saver.
  - Configurable FPS cap and internal render scale (`0.25x` to `1.0x`).
  - Sleeps in `GetMessageW` (near 0% CPU/GPU) when all monitors are paused.
- **System Tray & Live WGSL Hot-Reload**:
  - Native Win32 tray menu to pause/resume, switch FPS/scale presets, toggle cursor reactivity, open `shaders/` or `config.toml`, toggle Run at Startup, or install as the Windows Screensaver.
  - Watches `config.toml` and `shaders/*.wgsl` for live hot-reload with validation error fallback.
- **Windows Screensaver Mode (`.scr`)**:
  - Supports `/s` (fullscreen screensaver), `/p <hwnd>` (Screen Saver Settings preview), `/c` (open config), and `--install-screensaver` / `--uninstall-screensaver` (user-level `HKCU` registration, no admin required).

## Build & Run

```powershell
cd public/MiniProjects/rust
cargo build --release
.\target\release\singularity-wallpaper.exe
```

### CLI Options
- `--wallpaper` (default): Start desktop wallpaper mode with system tray icon.
- `/s` or `--screensaver`: Run fullscreen screensaver across all monitors.
- `/p <hwnd>` or `--preview <hwnd>`: Render inside the Windows Screen Saver preview window.
- `/c` or `/c:<hwnd>`: Open `config.toml` in your default editor.
- `--install-screensaver`: Copy executable as `Singularity.scr` into `%LOCALAPPDATA%\SingularityWallpaper\` and set `HKCU\Control Panel\Desktop\SCRNSAVE.EXE`.
- `--uninstall-screensaver`: Remove the per-user screensaver registration.
