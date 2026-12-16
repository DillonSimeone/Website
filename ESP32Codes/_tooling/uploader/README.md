# PlatformIO Web Uploader

Browser UI for compiling, flashing, and serial-monitoring any PlatformIO project under `public/ESP32Codes`. For projects with a `data/` folder (LittleFS), a full flash runs **`upload` then `uploadfs`** so firmware and the captive-portal UI stay in sync.

## Quick start

1. Prerequisites: **Node.js**, **PlatformIO CLI** (`pio` on `PATH` or under `~/.platformio/penv`).
2. Double-click [`start-uploader.bat`](start-uploader.bat), **or** from this folder:

```bat
npm install
node start-wrapper.js
```

3. Open **http://localhost:3567** (the wrapper picks the next free port if 3567 is busy).
4. Pick a project from the catalog → choose a COM **port** → choose an **ENV** → **BUILD & FLASH DEVICE**.

`firmware/upload.bat` inside Haxel (and similar projects) launches this same tool.

## UI walkthrough

| Control | What it does |
|--------|----------------|
| Project list | Scans `PlatformIO/` (+ MicroPython) for `platformio.ini` projects |
| ENV dropdown | PlatformIO environments from that project's `platformio.ini`, with feature-flag labels when present (e.g. Haxel `c3WIFI — WiFi · LED · Audio · Knobs · OLED · ESP32-C3`) |
| Port / Baud | Target serial port (auto-scanned on startup) and monitor baud |
| **BUILD & FLASH DEVICE** | `pio run -t upload` (and `-t uploadfs` when that env needs LittleFS — WiFi portals; skipped for BLE) |
| **QUICK FLASH** | Reuses an up-to-date `.pio/build/<env>/` binary via `esptool` directly when source files haven't changed |
| Serial monitor tab | Live `pyserial` monitor (opens with DTR/RTS low to avoid unintended resets); paused during flash, auto-resumes after |
| Kill | Stops the active build/monitor process |

### Shared Platform Isolation

All PlatformIO toolchains and frameworks stay under one root (`~/.platformio`), automatically grouped by platform family so switching projects never clobbers or re-downloads packages:

- Standard PlatformIO (`espressif32@6.6.0`, `raspberrypi`, `ch32v`, etc.) → `~/.platformio`
- `pioarduino` projects (e.g. Haxel on `61.04.00`, HumanDetector on `54.03.20`) → `~/.platformio/pioarduino/v<major>`

### Haxel Profiles (example)

In the catalog pick **Haxel/firmware**, then:

| ENV | Role | Flash notes |
|-----|------|-------------|
| `c3WIFI` / `c6WIFI` / `s3WIFI` / `devWIFI` | WiFi portal + ESP-NOW mesh | `upload` + `uploadfs` |
| `c3BLU` / `c6BLU` / `s3BLU` / `devBLU` | Standalone BLE | `upload` only |

## Manual PlatformIO (no uploader)

From any project directory that has a `platformio.ini`:

```bat
pio run -e <env> -t upload
pio run -e <env> -t uploadfs
pio device monitor
```

### Download mode (ESP32-C3)

If upload fails or the COM port vanishes:

1. Hold **BOOT**
2. Press/release **RESET**
3. Release **BOOT**
4. Retry the flash

## Notes

- Workspace root for scanning is four levels above this folder (`public/ESP32Codes`’s parent context as resolved by `server.js`).
- The server forces UTF-8 for PlatformIO/esptool so Windows consoles do not choke on Unicode progress bars.
- Port default: `3567` (`PORT` env var overrides).
